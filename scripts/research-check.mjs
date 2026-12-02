// Is public/data/research.json well-formed?   node scripts/research-check.mjs
// The research agent runs this before committing; a non-zero exit means nothing may be pushed.
import { readFileSync } from 'node:fs'

const read = (f) => JSON.parse(readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8'))
const errors = []
const bad = (where, what) => errors.push(`${where}: ${what}`)
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))
const web = (u) => typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u) && u.length <= 300
const ZONE = /^(AoE|UTC|GMT|UTC[+-]\d{1,2}|PT|ET|CT|MT|PST|PDT|MST|MDT|EST|EDT|HST|CET|CEST|BST|JST|KST)$/
const only = (obj, keys, where) => Object.keys(obj).filter((k) => !keys.includes(k)).forEach((k) => bad(where, `unknown field "${k}"`))

let data
try {
  data = read('research.json')
} catch (e) {
  console.error('research.json is not valid JSON:', e.message)
  process.exit(1)
}
const ids = new Set(read('conferences.json').map((c) => c.id))
const thisYear = new Date().getFullYear()

if (typeof data !== 'object' || !data || Array.isArray(data)) bad('file', 'must be an object')
else {
  only(data, ['updatedAt', 'confs'], 'file')
  if (data.updatedAt !== '' && !isDate(data.updatedAt)) bad('updatedAt', 'must be YYYY-MM-DD')
  if (typeof data.confs !== 'object' || !data.confs || Array.isArray(data.confs)) bad('confs', 'must be an object keyed by conference id')
  else
    for (const [id, editions] of Object.entries(data.confs)) {
      if (!ids.has(id)) bad(id, 'not a conference id in conferences.json')
      if (!Array.isArray(editions)) {
        bad(id, 'must be a list of editions')
        continue
      }
      if (new Set(editions.map((e) => e?.year)).size !== editions.length) bad(id, 'two entries for the same year')
      editions.forEach((e, i) => {
        const at = `${id}[${i}]`
        if (typeof e !== 'object' || !e) return bad(at, 'must be an object')
        only(e, ['year', 'url', 'rounds', 'evidence', 'checkedAt', 'result'], at)
        if (!Number.isInteger(e.year) || e.year < thisYear - 1 || e.year > thisYear + 2) bad(at, `year ${e.year} is out of range`)
        if (!['complete', 'incomplete', 'not_found'].includes(e.result)) bad(at, 'result must be complete, incomplete or not_found')
        if (!isDate(e.checkedAt)) bad(at, 'checkedAt must be YYYY-MM-DD')
        if (!Array.isArray(e.rounds) || e.rounds.length > 12) return bad(at, 'rounds must be a list of at most 12')
        if (!Array.isArray(e.evidence) || e.evidence.length > 12) return bad(at, 'evidence must be a list of at most 12 lines')
        e.evidence.forEach((l) => (typeof l !== 'string' || l.length < 8 || l.length > 260) && bad(at, 'each evidence line is 8 to 260 characters of page text'))
        if (e.result === 'not_found' ? e.rounds.length : !e.rounds.length) bad(at, 'not_found has no rounds; anything else has at least one')
        if (e.rounds.length && (!web(e.url) || !e.evidence.length)) bad(at, 'an edition with rounds needs an http(s) url and evidence lines')
        if (e.url !== '' && !web(e.url)) bad(at, 'url must be http(s) or empty')
        e.rounds.forEach((r, j) => {
          const rat = `${at}.rounds[${j}]`
          if (typeof r !== 'object' || !r) return bad(rat, 'must be an object')
          only(r, ['abstract', 'deadline', 'time', 'tz', 'noti', 'more'], rat)
          if (!isDate(r.deadline)) return bad(rat, 'deadline must be YYYY-MM-DD')
          if (r.deadline < `${e.year - 2}-06-01` || r.deadline > `${e.year}-12-31`) bad(rat, `deadline ${r.deadline} does not belong to the ${e.year} edition`)
          if (r.abstract && (!isDate(r.abstract) || r.abstract > r.deadline)) bad(rat, 'abstract must be a date on or before the deadline')
          if (r.noti && (!isDate(r.noti) || r.noti <= r.deadline)) bad(rat, 'noti must be a date after the deadline')
          if ((r.time === undefined) !== (r.tz === undefined)) bad(rat, 'time and tz go together')
          if (r.time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) bad(rat, 'time must be HH:MM')
          if (r.tz !== undefined && !ZONE.test(r.tz)) bad(rat, `tz "${r.tz}" is not one the site understands (AoE, UTC, UTC-5, PT, ET, CET, KST…)`)
          if (r.more !== undefined) {
            if (!Array.isArray(r.more) || r.more.length > 10) return bad(rat, 'more must be a list of at most 10')
            r.more.forEach((m) => {
              if (typeof m !== 'object' || !m) return bad(rat, 'each extra date must be an object')
              only(m, ['label', 'date', 'end'], `${rat}.more`)
              if (typeof m.label !== 'string' || m.label.length < 3 || m.label.length > 60 || /[<>{}]|https?:/i.test(m.label)) bad(rat, `extra date label "${m.label}" must be 3 to 60 plain characters`)
              if (!isDate(m.date)) bad(rat, 'extra date must be YYYY-MM-DD')
              if (m.end !== undefined && (!isDate(m.end) || m.end < m.date)) bad(rat, 'end must be a date on or after date')
            })
          }
        })
      })
    }
}
if (errors.length) {
  console.error(`research.json has ${errors.length} problem(s):\n` + errors.map((e) => '  ' + e).join('\n'))
  process.exit(1)
}
console.log(`research.json is fine: ${Object.keys(data.confs).length} conferences, ${Object.values(data.confs).flat().length} editions.`)
