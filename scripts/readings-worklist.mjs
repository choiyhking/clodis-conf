// The site-reading agent's worklist for one run.   node scripts/readings-worklist.mjs
// Lists every conference tracked on the site, by name: the daily run reads all of them, so that a changed
// date (an extension) is picked up the next day. For each one it prints, as JSON, where to start reading and
// what the last reading recorded.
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
const readings = load('site-readings.json', { confs: {} }).confs ?? {}
const today = new Date().toISOString().slice(0, 10)
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '')
const web = (u) => typeof u === 'string' && /^https?:\/\//i.test(u)

const list = confs.map((c) => {
  const mine = [...(readings[c.id] ?? [])].sort((a, b) => b.year - a.year)
  const verified = deadlines.filter((d) => d.confId === c.id && d.status === 'verified' && !d.added && isDate(d.deadline)) // not a side track a person added: the agent reads the main track only
  // Where to start reading: pages on record, newest edition first; for one edition the agent's own page,
  // dates or not, comes before the address a lab member stored.
  const pages = [
    ...mine.map((e) => ({ year: e.year, url: e.url, rank: 0 })),
    ...verified.map((d) => ({ year: d.year, url: d.url, rank: 1 })),
  ].filter((p) => web(p.url)).sort((a, b) => b.year - a.year || a.rank - b.rank)
  // A conference added with a side track only has no page of the main track yet: start from the side track's.
  if (!pages.length) pages.push(...deadlines.filter((d) => d.confId === c.id && d.added && web(d.url)).sort((a, b) => b.year - a.year).map((d) => ({ year: d.year, url: d.url, rank: 2 })))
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
