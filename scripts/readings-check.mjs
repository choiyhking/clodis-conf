// Is public/data/site-readings.json well-formed?   node scripts/readings-check.mjs
// The site-reading agent runs this before committing; a non-zero exit means nothing may be pushed.
import { readFileSync } from 'node:fs'
import { siteData } from './tracked.mjs'

const read = (f) => JSON.parse(readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8'))
const errors = []
const bad = (where, what) => errors.push(`${where}: ${what}`)
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))
const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10)
const web = (u) => typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u) && u.length <= 300
const ZONE = /^(AoE|UTC|GMT|UTC[+-]\d{1,2}|PT|ET|CT|MT|PST|PDT|MST|MDT|EST|EDT|HST|CET|CEST|BST|JST|KST)$/
const only = (obj, keys, where) => Object.keys(obj).filter((k) => !keys.includes(k)).forEach((k) => bad(where, `unknown field "${k}"`))

let data
try {
  data = read('site-readings.json')
} catch (e) {
  console.error('site-readings.json is not valid JSON:', e.message)
  process.exit(1)
}
// Without the shared database the ids cannot be checked; everything else still is.
const site = await siteData()
const ids = site ? new Set(site.confs.map((c) => c.id)) : null
if (!ids) console.error('conference ids were not checked')
const thisYear = new Date().getFullYear()

if (typeof data !== 'object' || !data || Array.isArray(data)) bad('file', 'must be an object')
else {
  only(data, ['updatedAt', 'confs'], 'file')
  if (data.updatedAt !== '' && !isDate(data.updatedAt)) bad('updatedAt', 'must be YYYY-MM-DD')
  if (typeof data.confs !== 'object' || !data.confs || Array.isArray(data.confs)) bad('confs', 'must be an object keyed by conference id')
  else
    for (const [id, editions] of Object.entries(data.confs)) {
      if (ids && !ids.has(id)) bad(id, 'not a conference tracked on the site')
      if (!Array.isArray(editions)) {
        bad(id, 'must be a list of editions')
        continue
      }
      if (new Set(editions.map((e) => e?.year)).size !== editions.length) bad(id, 'two entries for the same year')
      editions.forEach((e, i) => {
        const at = `${id}[${i}]`
        if (typeof e !== 'object' || !e) return bad(at, 'must be an object')
        only(e, ['year', 'url', 'rounds', 'evidence', 'checkedAt', 'result', 'place', 'eventStart', 'eventEnd'], at)
        if (!Number.isInteger(e.year) || e.year < thisYear - 1 || e.year > thisYear + 2) bad(at, `year ${e.year} is out of range`)
        if (!['complete', 'incomplete', 'not_found'].includes(e.result)) bad(at, 'result must be complete, incomplete or not_found')
        if (!isDate(e.checkedAt)) bad(at, 'checkedAt must be YYYY-MM-DD')
        if (!Array.isArray(e.rounds) || e.rounds.length > 12) return bad(at, 'rounds must be a list of at most 12')
        if (!Array.isArray(e.evidence) || e.evidence.length > 12) return bad(at, 'evidence must be a list of at most 12 lines')
        e.evidence.forEach((l) => (typeof l !== 'string' || l.length < 8 || l.length > 260) && bad(at, 'each evidence line is 8 to 260 characters of page text'))
        if (e.result === 'not_found' ? e.rounds.length : !e.rounds.length) bad(at, 'not_found has no rounds; anything else has at least one')
        if (e.rounds.length && (!web(e.url) || !e.evidence.length)) bad(at, 'an edition with rounds needs an http(s) url and evidence lines')
        if (e.url !== '' && !web(e.url)) bad(at, 'url must be http(s) or empty')
        // Where and when the conference itself is held: optional, recorded only when the page states them.
        if (e.place !== undefined && (typeof e.place !== 'string' || e.place.length < 3 || e.place.length > 80 || /[\r\n<>]/.test(e.place))) bad(at, 'place is 3 to 80 characters on one line, like "Rennes, France" or "Virtual"')
        if (typeof e.place === 'string' && /^(tbd|tba)$/i.test(e.place.trim())) bad(at, 'leave place out when it is not announced')
        if (e.eventStart !== undefined && !isDate(e.eventStart)) bad(at, 'eventStart must be YYYY-MM-DD')
        if (e.eventEnd !== undefined && (!isDate(e.eventEnd) || !isDate(e.eventStart) || e.eventEnd < e.eventStart || e.eventEnd > addDays(e.eventStart, 21))) bad(at, 'eventEnd must be a date on or within three weeks after eventStart')
        if (isDate(e.eventStart) && Number(e.eventStart.slice(0, 4)) !== e.year && e.eventStart < `${e.year}-01-01`) bad(at, `eventStart ${e.eventStart} is before the ${e.year} edition's year`)
        if (isDate(e.eventStart) && e.eventStart > `${e.year + 1}-03-31`) bad(at, `eventStart ${e.eventStart} is too late for the ${e.year} edition`)
        if (isDate(e.eventStart) && Array.isArray(e.rounds) && e.rounds.some((r) => isDate(r?.deadline) && r.deadline >= e.eventStart)) bad(at, 'the conference cannot start before its own submission deadline')
        if ((e.place !== undefined || e.eventStart !== undefined) && !web(e.url)) bad(at, 'place and conference dates need the url of the page they were read from')
        // The site numbers rounds by their place in the list ("1/2", "2/2"), so they go in date order, each once.
        const due = e.rounds.map((r) => r?.deadline).filter(isDate)
        if (due.some((d, j) => j > 0 && d <= due[j - 1])) bad(at, 'rounds must be in order of deadline, earliest first, with no deadline twice')
        e.rounds.forEach((r, j) => {
          const rat = `${at}.rounds[${j}]`
          if (typeof r !== 'object' || !r) return bad(rat, 'must be an object')
          only(r, ['abstract', 'deadline', 'time', 'tz', 'noti'], rat)
          if (!isDate(r.deadline)) return bad(rat, 'deadline must be YYYY-MM-DD')
          if (r.deadline < `${e.year - 2}-06-01` || r.deadline > `${e.year}-12-31`) bad(rat, `deadline ${r.deadline} does not belong to the ${e.year} edition`)
          if (r.abstract && (!isDate(r.abstract) || r.abstract > r.deadline)) bad(rat, 'abstract must be a date on or before the deadline')
          if (r.noti && (!isDate(r.noti) || r.noti <= r.deadline)) bad(rat, 'noti must be a date after the deadline')
          if (r.time !== undefined && r.tz === undefined) bad(rat, 'a time needs its tz (tz alone is fine: the page named a zone but no clock time)')
          if (r.time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) bad(rat, 'time must be HH:MM')
          if (r.tz !== undefined && !ZONE.test(r.tz)) bad(rat, `tz "${r.tz}" is not one the site understands (AoE, UTC, UTC-5, PT, ET, CET, KST…)`)
        })
      })
    }
}
if (errors.length) {
  console.error(`site-readings.json has ${errors.length} problem(s):\n` + errors.map((e) => '  ' + e).join('\n'))
  process.exit(1)
}
console.log(`site-readings.json is fine: ${Object.keys(data.confs).length} conferences, ${Object.values(data.confs).flat().length} editions.`)
