// The site-reading agent's worklist for one run.   node scripts/readings-worklist.mjs
// Lists every conference tracked on the site, by name: the daily run reads all of them, so that a changed
// date (an extension) is picked up the next day. For each one it prints, as JSON, where to start reading and
// what the last reading recorded. Dates from ccfddl are left out on purpose: only its page addresses are
// passed on, so that nothing but the conference's own page can end up in the record.
// See docs/site-reading-agent.md.
import { readFileSync } from 'node:fs'
import { siteData } from './tracked.mjs'

// A file that is not there yet counts as empty. One that is there and cannot be read stops the run: a
// worklist that silently shows no earlier readings would have every conference compared with nothing.
const load = (f, empty) => {
  let text
  try {
    text = readFileSync(new URL(`../public/data/${f}`, import.meta.url), 'utf8')
  } catch (e) {
    if (e.code === 'ENOENT') return empty
    console.error(`No worklist: public/data/${f} cannot be read (${e.message}).`)
    process.exit(1)
  }
  try {
    return JSON.parse(text)
  } catch (e) {
    console.error(`No worklist: public/data/${f} is not valid JSON (${e.message}). Restore it with git before reading anything.`)
    process.exit(1)
  }
}
// The conferences tracked on the site and their deadlines on record (the shared database).
const site = await siteData()
if (!site) {
  console.error('No worklist: without the shared database there is no list of tracked conferences. Try again later.')
  process.exit(1)
}
const { confs, deadlines } = site
const ccfddl = load('ccfddl.json', { ccfddl: {} }).ccfddl ?? {}
const readings = load('site-readings.json', { confs: {} }).confs ?? {}
const today = new Date().toISOString().slice(0, 10)
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '')
const web = (u) => typeof u === 'string' && /^https?:\/\//i.test(u)

const list = confs.map((c) => {
  const mine = [...(readings[c.id] ?? [])].sort((a, b) => b.year - a.year)
  const verified = deadlines.filter((d) => d.confId === c.id && d.status === 'verified' && !d.added && isDate(d.deadline)) // not a side track a person added: the agent reads the main track only
  // Where to start reading: pages on record, newest edition first; for one edition the agent's own page,
  // dates or not, comes before the address a lab member stored and the one ccfddl links.
  const pages = [
    ...mine.map((e) => ({ year: e.year, url: e.url, rank: 0 })),
    ...verified.map((d) => ({ year: d.year, url: d.url, rank: 1 })),
    ...((c.ccfddl && ccfddl[c.ccfddl]?.editions) || []).map((e) => ({ year: e.year, url: e.link, rank: 2 })),
  ].filter((p) => web(p.url)).sort((a, b) => b.year - a.year || a.rank - b.rank)
  return {
    id: c.id,
    acronym: c.acronym,
    name: c.name,
    urls: [...new Set(pages.map((p) => p.url))].slice(0, 3),
    // What the last reading recorded, to compare with what the page says today. Empty rounds: no dates then.
    onRecord: mine.map(({ year, checkedAt, url, rounds, place, eventStart, eventEnd }) => ({ year, checkedAt, url, rounds: rounds ?? [], place, eventStart, eventEnd })),
    // Coming deadlines a lab member confirmed by hand: a page that says otherwise goes in the report.
    confirmed: verified.filter((d) => d.deadline >= today).sort((a, b) => a.deadline.localeCompare(b.deadline))
      .map((d) => ({ year: d.year, abstract: d.abstract || undefined, deadline: d.deadline, time: d.time || undefined, tz: d.tz || undefined, noti: d.notiEstimated ? undefined : d.noti || undefined })),
  }
}).sort((a, b) => a.acronym.localeCompare(b.acronym, 'en', { sensitivity: 'base' }))
console.log(JSON.stringify({ today, conferences: list.length, list }, null, 1))
