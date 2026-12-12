// Is public/data/site-readings.json well-formed?   node scripts/readings-check.mjs
// The site-reading agent runs this before committing.
//   Problems  a non-zero exit: nothing may be committed until they are fixed.
//   Warnings  printed, exit 0: each may be a mistake or may be fine. Look at every one, fix it or say why
//             it stands in the report.
//   Changes   what differs from the last commit, for the report (old → new).
//   Not read  conferences whose page has not been read for some days, for the report.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { siteData } from './tracked.mjs'

const FILE = 'public/data/site-readings.json'
const root = fileURLToPath(new URL('..', import.meta.url))
const errors = []
const warnings = []
const bad = (where, what) => errors.push(`${where}: ${what}`)
const warn = (where, what) => warnings.push(`${where}: ${what}`)
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))
const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10)
const gap = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000)
const web = (u) => typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u) && u.length <= 300
const ZONE = /^(AoE|UTC|GMT|UTC[+-]\d{1,2}|PT|ET|CT|MT|PST|PDT|MST|MDT|EST|EDT|HST|CET|CEST|BST|JST|KST)$/
const only = (obj, keys, where) => Object.keys(obj).filter((k) => !keys.includes(k)).forEach((k) => bad(where, `unknown field "${k}"`))
// A day ahead of UTC is still today somewhere (Korea is nine hours ahead).
const latest = addDays(new Date().toISOString().slice(0, 10), 1)
const thisYear = new Date().getFullYear()

// Limits on how far apart an edition's dates can be. Readings so far: notification 35 to 130 days after the
// deadline, abstract at most 10 days before it. Beyond these a year was misread.
const NOTI_WITHIN = 240
const ABSTRACT_WITHIN = 60
const SAME_ROUND = 14 // two rounds this close are usually one deadline and its extension
const STALE = 3 // days without a reading before a conference is named: its page keeps failing to load

// A place is "City, Country"; with a state or province code for the USA and Canada.
/** One spelling per country: the ones official sites write in several ways. */
const COUNTRY = {
  'United Kingdom': 'UK', 'Great Britain': 'UK', England: 'UK', Scotland: 'UK', Wales: 'UK', 'Northern Ireland': 'UK',
  Korea: 'South Korea', 'Republic of Korea': 'South Korea', 'Korea, Republic of': 'South Korea',
  'The Netherlands': 'Netherlands', 'P.R. China': 'China', 'PR China': 'China', "People's Republic of China": 'China',
  'Türkiye': 'Turkey', Turkiye: 'Turkey', 'Czech Republic': 'Czechia', 'United Arab Emirates': 'UAE',
}
const ONE_NAME = new Set(['Virtual', 'Singapore', 'Hong Kong', 'Macau', 'Monaco', 'Luxembourg'])
// An edition held in several cities at once names each of them, the first one first, with "; " between:
// "Sydney, Australia; Atlanta, GA, USA; Paris, France".
function placeProblem(p) {
  if (typeof p !== 'string') return 'is text, like "Rennes, France" or "Virtual"'
  const each = p.split('; ')
  if (each.length > 4) return 'names at most four cities'
  if (new Set(each).size < each.length) return 'names each city once'
  return each.map(onePlace).find(Boolean) ?? ''
}
function onePlace(p) {
  if (p.length < 3 || p.length > 80 || /[\r\n<>]/.test(p)) return 'is 3 to 80 characters on one line, like "Rennes, France" or "Virtual"'
  if (p.includes(';')) return 'with several cities has "; " between them: "Sydney, Australia; Paris, France"'
  if (/^(tbd|tba)$/i.test(p.trim())) return 'is left out when it is not announced'
  if (ONE_NAME.has(p)) return ''
  if (/\d/.test(p)) return 'is a city and a country: no dates, numbers or postcodes'
  if (!/[a-z]/.test(p)) return 'is written "Rennes, France", not in capitals'
  if (!/^[^,]+(, [^,]+)+$/.test(p)) return 'is "City, Country" (or "Virtual")'
  if (/hybrid|online|virtual|[()\/&]/i.test(p)) return 'is the city and country alone: nothing about hybrid or online (an online-only edition is "Virtual")'
  if (/, (United States( of America)?|U\.S\.A?\.?|US)$/.test(p)) return 'ends in "USA" for the United States'
  const country = p.split(', ').pop()
  if (COUNTRY[country]) return `ends in "${COUNTRY[country]}", not "${country}"`
  if (/, USA$/.test(p) && !/^[^,]+, [A-Z]{2}, USA$/.test(p)) return 'in the United States is "City, ST, USA" with the two-letter state code'
  if (/, Canada$/.test(p) && !/^[^,]+, [A-Z]{2}, Canada$/.test(p)) return 'in Canada is "City, PR, Canada" with the two-letter province code'
  return ''
}

// Is this date printed in one of the evidence lines? The month (by name or as a number) and the day must be
// on the same line. Lines seldom repeat the year, so it is not looked for.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
function inEvidence(date, lines) {
  const [, m, d] = date.split('-').map(Number)
  const day = new RegExp(`(^|\\D)0?${d}(\\D|$)`)
  const named = new RegExp(`\\b${MONTHS[m - 1]}`, 'i')
  const numeric = new RegExp(`(^|\\D)(0?${m}[/.-]0?${d}|0?${d}[/.-]0?${m})(\\D|$)`)
  return lines.some((l) => (named.test(l) && day.test(l)) || numeric.test(l))
}
// A deadline the page gives as a rule ("the 1st of every month") is not printed as a date anywhere.
const RULE = /every (other )?(month|week)|each month|monthly|of the (previous|next|following|same) month/i

let data
try {
  data = JSON.parse(readFileSync(new URL(`../${FILE}`, import.meta.url), 'utf8'))
} catch (e) {
  console.error('site-readings.json is not valid JSON:', e.message)
  process.exit(1)
}
// Without the shared database the ids cannot be checked; everything else still is.
const site = await siteData()
const ids = site ? new Set(site.confs.map((c) => c.id)) : null
if (!ids) console.error('conference ids were not checked')

if (typeof data !== 'object' || !data || Array.isArray(data)) bad('file', 'must be an object')
else {
  only(data, ['updatedAt', 'confs'], 'file')
  if (!isDate(data.updatedAt) || data.updatedAt > latest) bad('updatedAt', 'must be the date of this run, YYYY-MM-DD')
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
        only(e, ['year', 'url', 'rounds', 'evidence', 'checkedAt', 'place', 'eventStart', 'eventEnd'], at)
        if (!Number.isInteger(e.year) || e.year < thisYear - 1 || e.year > thisYear + 2) bad(at, `year ${e.year} is out of range`)
        if (!isDate(e.checkedAt) || e.checkedAt > latest) bad(at, 'checkedAt must be the day the page was read, YYYY-MM-DD, not a day to come')
        if (!Array.isArray(e.rounds) || e.rounds.length > 12) return bad(at, 'rounds must be a list of at most 12')
        if (!Array.isArray(e.evidence) || e.evidence.length > 16) return bad(at, 'evidence must be a list of at most 16 lines')
        e.evidence.forEach((l) => (typeof l !== 'string' || l.length < 8 || l.length > 260) && bad(at, 'each evidence line is 8 to 260 characters of page text'))
        if (e.url !== '' && !web(e.url)) bad(at, 'url must be http(s) or empty')
        // Anything read off a page names the page and quotes the lines it was read from.
        const stated = e.rounds.length || e.place !== undefined || e.eventStart !== undefined
        if (stated && (!web(e.url) || !e.evidence.length)) bad(at, 'rounds, a place or conference dates need the http(s) url of the page and the evidence lines they were read from')

        // Where and when the conference itself is held: optional, recorded only when the page states them.
        if (e.place !== undefined && placeProblem(e.place)) bad(at, `place ${placeProblem(e.place)}`)
        if (e.eventStart !== undefined && !isDate(e.eventStart)) bad(at, 'eventStart must be YYYY-MM-DD')
        if (e.eventEnd !== undefined && (!isDate(e.eventEnd) || !isDate(e.eventStart) || e.eventEnd < e.eventStart || e.eventEnd > addDays(e.eventStart, 21))) bad(at, 'eventEnd must be a date on or within three weeks after eventStart')
        if (isDate(e.eventStart) && e.eventStart < `${e.year}-01-01`) bad(at, `eventStart ${e.eventStart} is before the ${e.year} edition's year`)
        if (isDate(e.eventStart) && e.eventStart > `${e.year + 1}-03-31`) bad(at, `eventStart ${e.eventStart} is too late for the ${e.year} edition`)
        if (isDate(e.eventStart) && e.rounds.some((r) => isDate(r?.deadline) && r.deadline >= e.eventStart)) bad(at, 'the conference cannot start before its own submission deadline')
        if (isDate(e.eventStart) && e.rounds.some((r) => isDate(r?.noti) && r.noti >= e.eventStart)) bad(at, 'the conference cannot start before its own notification')

        // The site numbers rounds by their place in the list ("1/2", "2/2"), so they go in date order, each once.
        const due = e.rounds.map((r) => r?.deadline).filter(isDate)
        if (due.some((d, j) => j > 0 && d <= due[j - 1])) bad(at, 'rounds must be in order of deadline, earliest first, with no deadline twice')
        else due.forEach((d, j) => j > 0 && gap(d, due[j - 1]) <= SAME_ROUND && warn(at, `rounds ${due[j - 1]} and ${d} are ${gap(d, due[j - 1])} days apart: if one is the other extended, keep only the new date`))

        e.rounds.forEach((r, j) => {
          const rat = `${at}.rounds[${j}]`
          if (typeof r !== 'object' || !r) return bad(rat, 'must be an object')
          only(r, ['abstract', 'deadline', 'time', 'tz', 'noti'], rat)
          if (!isDate(r.deadline)) return bad(rat, 'deadline must be YYYY-MM-DD')
          if (r.deadline < `${e.year - 1}-01-01` || r.deadline > `${e.year}-12-31`) bad(rat, `deadline ${r.deadline} does not belong to the ${e.year} edition`)
          if (r.abstract !== undefined && (!isDate(r.abstract) || r.abstract > r.deadline || gap(r.deadline, r.abstract) > ABSTRACT_WITHIN)) bad(rat, `abstract must be a date on or within ${ABSTRACT_WITHIN} days before the deadline`)
          if (r.noti !== undefined && (!isDate(r.noti) || r.noti <= r.deadline || gap(r.noti, r.deadline) > NOTI_WITHIN)) bad(rat, `noti must be a date after the deadline, within ${NOTI_WITHIN} days of it`)
          if (r.time !== undefined && r.tz === undefined) bad(rat, 'a time needs its tz (tz alone is fine: the page named a zone but no clock time)')
          if (r.time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) bad(rat, 'time must be HH:MM')
          if (r.tz !== undefined && !ZONE.test(r.tz)) bad(rat, `tz "${r.tz}" is not one the site understands (AoE, UTC, UTC-5, PT, ET, CET, KST…)`)
        })

        // Every date should be one an evidence line prints.
        const lines = e.evidence.filter((l) => typeof l === 'string')
        if (!lines.some((l) => RULE.test(l))) {
          const dates = [
            ...e.rounds.flatMap((r) => (r && typeof r === 'object' ? ['abstract', 'deadline', 'noti'].map((f) => [f, r[f]]) : [])),
            ['eventStart', e.eventStart],
            ['eventEnd', e.eventEnd],
          ].filter(([, d]) => isDate(d) && !inEvidence(d, lines))
          if (dates.length) warn(at, `no evidence line prints ${dates.map(([f, d]) => `${f} ${d}`).join(', ')}: add the line it was read from, or remove a date the page does not state`)
        }
      })
    }
}
if (errors.length) {
  console.error(`site-readings.json has ${errors.length} problem(s):\n` + errors.map((e) => '  ' + e).join('\n'))
  process.exit(1)
}

// What changed since the last commit. A date that is gone is a warning: a page that did not load in full is
// no reason to lose what an earlier run read.
const changes = []
let before = null
try {
  // READINGS_BASE names another commit to compare with, for trying the script out; a run compares with the last one.
  before = JSON.parse(execFileSync('git', ['show', `${process.env.READINGS_BASE || 'HEAD'}:${FILE}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 }))
} catch {
  console.error('the last commit could not be read: changes were not compared')
}
if (before?.confs) {
  let added = 0
  for (const [id, was] of Object.entries(before.confs)) {
    for (const o of Array.isArray(was) ? was : []) {
      if (!o || o.year < thisYear - 1) continue // an edition older than last year is dropped on purpose
      const at = `${id} ${o.year}`
      const n = (data.confs[id] ?? []).find((e) => e.year === o.year)
      if (!n) {
        if ((o.rounds ?? []).length || o.place || o.eventStart) warn(at, 'the entry is gone')
        continue
      }
      const left = [...n.rounds]
      for (const r of o.rounds ?? []) {
        const same = left.map((x) => [Math.abs(gap(x.deadline, r.deadline)), x]).filter(([g]) => g <= 45).sort((a, b) => a[0] - b[0])[0]?.[1]
        if (!same) {
          warn(at, `the round due ${r.deadline} is gone`)
          continue
        }
        left.splice(left.indexOf(same), 1)
        for (const f of ['abstract', 'deadline', 'time', 'tz', 'noti']) {
          if (r[f] === same[f]) continue
          if (r[f] !== undefined && same[f] === undefined) warn(at, `round ${same.deadline}: ${f} ${r[f]} is gone`)
          else if (r[f] === undefined) added++
          else changes.push(`${at}: ${f} ${r[f]} → ${same[f]}`)
        }
      }
      added += left.length
      for (const f of ['place', 'eventStart', 'eventEnd']) {
        if (o[f] === n[f]) continue
        if (o[f] !== undefined && n[f] === undefined) warn(at, `${f} ${o[f]} is gone`)
        else if (o[f] === undefined) added++
        else changes.push(`${at}: ${f} ${o[f]} → ${n[f]}`)
      }
    }
  }
  for (const [id, now] of Object.entries(data.confs)) for (const e of now) if (!(before.confs[id] ?? []).some((o) => o.year === e.year)) added += e.rounds.length || 1
  console.log(`Changes since the last commit: ${changes.length} date(s) or place(s) changed, ${added} new.` + changes.map((c) => '\n  ' + c).join(''))
}
// What the site's table showed from the other collector (ccfddl) and shows differently after this reading. An edition
// the agent had no rounds for was shown with ccfddl's dates; once the page's rounds are on record they are the ones
// shown, and ccfddl only fills what the page did not state. The comparison above cannot see that: for it the edition,
// or the field, is simply new. The pairing here is plainer than the site's own (src/logic.ts, `collected`): rounds in
// date order, one to one when both sides list as many, otherwise the nearest within 45 days.
let ccfddl = null
try {
  ccfddl = JSON.parse(readFileSync(new URL('../public/data/ccfddl.json', import.meta.url), 'utf8')).ccfddl ?? {}
} catch {
  console.error('ccfddl.json could not be read: what the table showed from it was not compared')
}
if (before?.confs && site && ccfddl) {
  const byDeadline = (a, b) => a.deadline.localeCompare(b.deadline)
  const offset = (tz) => (tz === 'AoE' ? -12 : tz === 'UTC' || tz === 'GMT' ? 0 : /^UTC[+-]\d{1,2}$/.test(tz ?? '') ? Number(tz.slice(3)) : null)
  // The minute a deadline closes; like the site, 23:59 when no time is given. null when the zone is not a plain one.
  const moment = (date, time, tz) => {
    const off = offset(tz)
    if (off === null) return null
    const [h, m] = (/^\d\d:\d\d$/.test(time ?? '') ? time : '23:59').split(':').map(Number)
    return Date.parse(date) / 60000 + h * 60 + m - off * 60
  }
  const pair = (mine, theirs) => {
    if (mine.length === theirs.length) return mine.map((r, i) => [r, theirs[i]])
    const left = [...theirs]
    return mine.map((r) => {
      const t = left.map((x) => [Math.abs(gap(x.deadline, r.deadline)), x]).filter(([g]) => g <= 45).sort((a, b) => a[0] - b[0])[0]?.[1]
      if (t) left.splice(left.indexOf(t), 1)
      return [r, t]
    })
  }
  const replaced = []
  for (const c of site.confs) {
    for (const n of data.confs[c.id] ?? []) {
      const cc = c.ccfddl ? (ccfddl[c.ccfddl]?.editions ?? []).find((e) => e.year === n.year) : null
      const listed = (cc?.rounds ?? []).filter((r) => isDate(r.deadline))
      const theirs = (listed.some((r) => !r.comment) ? listed.filter((r) => !r.comment) : listed).sort(byDeadline)
      if (!n.rounds.length || !theirs.length) continue
      const at = `${c.id} ${n.year}`
      const had = (before.confs[c.id] ?? []).find((e) => e.year === n.year)?.rounds ?? []
      const aoe = n.evidence.some((l) => /AoE|anywhere on earth/i.test(String(l)))
      const twins = pair([...n.rounds].sort(byDeadline), theirs)
      for (const [r, t] of twins) {
        if (!t) continue
        if (!had.length) {
          // The table showed ccfddl's round as it stood
          const zone = r.tz ?? (aoe ? 'AoE' : r.time ? null : cc.timezone)
          const a = moment(t.deadline, t.time, cc.timezone), b = moment(r.deadline, r.time, zone)
          const sameMoment = a !== null && b !== null && Math.abs(a - b) <= 1
          const shift = gap(r.deadline, t.deadline)
          const full = (d, time, tz) => [d, time, tz].filter(Boolean).join(' ')
          if (t.deadline !== r.deadline) replaced.push(`${at}: deadline ${full(t.deadline, t.time, cc.timezone)} → ${full(r.deadline, r.time, zone)}${sameMoment ? ' (the same moment, written in another zone)' : ''}`)
          for (const f of ['abstract', 'noti']) {
            if (!isDate(t[f]) || r[f] === undefined || t[f] === r[f]) continue
            replaced.push(`${at}: ${f} ${t[f]} → ${r[f]}${sameMoment && gap(r[f], t[f]) === shift ? ' (the same day off as its deadline: another zone)' : ''}`)
          }
          continue
        }
        // The round was on record already: a field the page did not state then was filled from ccfddl
        const was = had.map((x) => [Math.abs(gap(x.deadline, r.deadline)), x]).filter(([g]) => g <= 45).sort((x, y) => x[0] - y[0])[0]?.[1]
        if (!was) continue
        const shown = { abstract: t.deadline === was.deadline ? t.abstract : '', noti: isDate(t.noti) && t.noti > was.deadline ? t.noti : '' }
        for (const f of ['abstract', 'noti']) if (was[f] === undefined && r[f] !== undefined && isDate(shown[f]) && shown[f] !== r[f]) replaced.push(`${at}: ${f} ${shown[f]} → ${r[f]}`)
      }
      if (!had.length) for (const t of theirs) if (!twins.some(([, x]) => x === t)) replaced.push(`${at}: the round due ${t.deadline} is no longer shown (the page does not list it)`)
    }
  }
  if (replaced.length) console.log(`Shown on the site until now from ccfddl, and different in this reading: ${replaced.length}. For the report only: the record stays what the page says.` + replaced.map((c) => '\n  ' + c).join(''))
}
// Conferences nobody has read lately. A page that could not be read leaves its entry as it was, so only the
// date of the last reading shows that it is being missed day after day.
const today = new Date().toISOString().slice(0, 10)
const stale = Object.entries(data.confs)
  .map(([id, editions]) => [id, Math.max(0, gap(today, editions.map((e) => e.checkedAt).sort().pop() ?? today))])
  .filter(([, days]) => days >= STALE).sort((a, b) => b[1] - a[1])
const never = ids ? [...ids].filter((id) => !(data.confs[id] ?? []).length).sort() : []
if (stale.length) console.log(`Not read for ${STALE} days or more: ` + stale.map(([id, days]) => `${id} (${days} days)`).join(', '))
if (never.length) console.log(`Never read: ${never.join(', ')}`)
if (warnings.length) console.log(`Warnings (${warnings.length}): look at each one, fix it or say in the report why it stands.\n` + warnings.map((w) => '  ' + w).join('\n'))
console.log(`site-readings.json is fine: ${Object.keys(data.confs).length} conferences, ${Object.values(data.confs).flat().length} editions.`)
