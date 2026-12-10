// Which conferences should the research agent read next?   node scripts/research-due.mjs [--all] [--limit 10]
// --all lists every conference, whatever was read before and whether or not anything is missing: the daily run
// re-reads all of them so that a changed date (an extension) is picked up the next day.
// Prints a JSON list, most useful first: what is known about each conference's coming edition, from which
// source, and what is still missing. See docs/research-agent.md.
import { readFileSync } from 'node:fs'
import { siteData } from './tracked.mjs'

const load = (f, fallback) => {
  try {
    return JSON.parse(readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8'))
  } catch {
    return fallback
  }
}
// The conferences tracked on the site and their deadlines on record (the shared database).
const site = await siteData()
if (!site) {
  console.error('No worklist: without the shared database there is no list of tracked conferences. Try again later.')
  process.exit(1)
}
const { confs, deadlines } = site
const auto = load('ccfddl.json', { ccfddl: {} })
const research = load('research.json', { confs: {} })

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name)
  return i > 0 ? process.argv[i + 1] : fallback
}
const all = process.argv.includes('--all')
const limit = all ? Infinity : Number(arg('--limit', 10))
const today = arg('--today', new Date().toISOString().slice(0, 10))
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '')
const days = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000)
// How long a finished check holds before the conference is due again.
const HOLD = { complete: 14, incomplete: 7, not_found: 21 }

const out = []
for (const c of confs) {
  const mine = research.confs?.[c.id] ?? []
  const last = mine.reduce((a, e) => (!a || (e.checkedAt ?? '') > a.checkedAt ? e : a), null)
  if (!all && last && isDate(last.checkedAt) && days(today, last.checkedAt) < (HOLD[last.result] ?? 7)) continue

  const ccf = (c.ccfddl && auto.ccfddl?.[c.ccfddl]?.editions) || []
  const stored = deadlines.filter((d) => d.confId === c.id)
  // Every round anyone knows about, tagged with where it came from.
  const known = [
    ...ccf.flatMap((e) => e.rounds.map((r) => ({ ...r, year: e.year, url: e.link, from: 'ccfddl' }))),
    ...mine.flatMap((e) => (e.rounds ?? []).map((r) => ({ ...r, year: e.year, url: e.url, from: 'agent' }))),
    ...stored.filter((d) => d.status === 'verified').map((d) => ({ abstract: d.abstract, deadline: d.deadline, noti: d.notiEstimated ? '' : d.noti, year: d.year, url: d.url, from: 'verified' })),
  ].filter((r) => isDate(r.deadline))
  const coming = known.filter((r) => r.deadline >= today).sort((a, b) => a.deadline.localeCompare(b.deadline))
  const next = coming[0]
  const lastClosed = known.filter((r) => r.deadline < today).map((r) => r.deadline).sort().pop()

  const missing = []
  let score = 0
  if (!next) {
    missing.push('next edition: no source has an open or coming deadline')
    // A call usually opens some months after the last one closed; right after a deadline there is little to find.
    score += lastClosed && days(today, lastClosed) < 150 ? 12 : 45
  } else {
    const same = coming.filter((r) => Math.abs(days(r.deadline, next.deadline)) <= 21)
    const sources = [...new Set(same.map((r) => r.from))]
    const dates = [...new Set(same.map((r) => r.deadline))]
    if (dates.length > 1) (missing.push(`sources disagree on the deadline: ${same.map((r) => `${r.from} ${r.deadline}`).join(', ')}`), (score += 40))
    else if (sources.length === 1 && sources[0] !== 'verified') (missing.push(`deadline known from ${sources[0]} only`), (score += 25))
    if (!same.some((r) => isDate(r.noti))) (missing.push('notification date'), (score += 22))
    if (!same.some((r) => r.time)) (missing.push('closing time and zone'), (score += 10))
    const left = days(next.deadline, today)
    score += left <= 45 ? 25 : left <= 120 ? 12 : 0
  }
  if (!missing.length && !all) continue
  if (!missing.length) missing.push('nothing missing: check that the dates on the page are still the same')
  if (!last) score += 5 // never looked at
  out.push({
    id: c.id,
    acronym: c.acronym,
    name: c.name,
    score,
    missing,
    // Where to start reading: the newest edition pages on record, newest first.
    urls: [...new Set(known.sort((a, b) => b.year - a.year).map((r) => r.url).filter(Boolean))].slice(0, 3),
    comingRounds: coming.slice(0, 6).map(({ from, year, abstract, deadline, time, noti }) => ({ from, year, abstract, deadline, time, noti })),
    lastClosedDeadline: lastClosed ?? '',
    // Where and when the edition is held, as recorded so far: read them off the site too (ccfddl is only a hint).
    venue: [
      ...mine.filter((e) => e.place || e.eventStart).map((e) => ({ from: 'agent', year: e.year, place: e.place ?? '', dates: [e.eventStart, e.eventEnd].filter(Boolean).join(' to ') })),
      ...ccf.filter((e) => e.place || e.date).map((e) => ({ from: 'ccfddl', year: e.year, place: e.place, dates: e.date })),
    ].sort((a, b) => b.year - a.year).slice(0, 3),
    lastCheck: last ? { on: last.checkedAt, result: last.result } : null,
  })
}
out.sort((a, b) => b.score - a.score || a.acronym.localeCompare(b.acronym))
console.log(JSON.stringify({ today, due: out.length, showing: Math.min(limit, out.length), list: all ? out : out.slice(0, limit) }, null, 1))
