// Daily copy of the ccfddl list.   npm run fetch-ccfddl
// GitHub Actions runs this and commits public/data/ccfddl.json.
//
// It copies the community-maintained ccfddl/ccf-deadlines list: every conference there, with its full name
// and the dates, place and time zone of its recent editions. A conference tracked on the site is linked to its entry by
// the key stored with it ("DB/sigmod"), and the Track dialog offers the list as suggestions.
//
// Conference sites themselves are read by the site-reading agent (docs/site-reading-agent.md), not here.
// Nothing collected is trusted blindly: the site shows these values as "Auto" until someone confirms them.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import yaml from 'js-yaml'

const DATA = new URL('../public/data/', import.meta.url)
const today = new Date().toISOString().slice(0, 10)
const thisYear = Number(today.slice(0, 4))
const dateOnly = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '')
const timeOnly = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(v) ? v.slice(11, 16) : '')

// ccfddl prints some places in capitals ("PHILADELPHIA, PENNSYLVANIA, USA", "Bologna, ITALY"): write them like
// the rest. Country and state codes and venue acronyms (USA, CA, KLCC, HKUST) are left as they are.
const KEEP = new Set(['USA', 'UK', 'UAE', 'HKUST', 'VIECON'])
const titled = (w) => w[0] + w.slice(1).toLowerCase()
export function tidyPlace(place) {
  const text = String(place ?? '').replace(/\s+/g, ' ').trim()
  // "TBD" is not a place: an empty one reads as undecided on the site.
  if (/^(tbd|tba|to be (determined|announced|decided))\.?$/i.test(text)) return ''
  const shouting = !/[a-z]/.test(text)
  return text
    .split(', ')
    .map((part) =>
      // In a place written all in capitals a two-letter part is a state code; every other word is a name.
      shouting && /^[A-Z]{2}$/.test(part)
        ? part
        : part.replace(/[A-Z][A-Z]+/g, (w) => (KEEP.has(w) || (!shouting && w.length < 5) ? w : titled(w))),
    )
    .join(', ')
}

function collectCcfddl() {
  const dir = mkdtempSync(join(tmpdir(), 'ccfddl-'))
  try {
    execFileSync('git', ['clone', '--depth', '1', '--quiet', 'https://github.com/ccfddl/ccf-deadlines.git', dir], { stdio: 'inherit' })
    const out = {}
    const root = join(dir, 'conference')
    for (const cat of readdirSync(root, { withFileTypes: true })) {
      if (!cat.isDirectory()) continue
      for (const file of readdirSync(join(root, cat.name))) {
        if (!file.endsWith('.yml')) continue
        let doc
        try {
          doc = yaml.load(readFileSync(join(root, cat.name, file), 'utf8'))
        } catch (e) {
          console.warn('skipped (bad YAML):', cat.name, file, e.message)
          continue
        }
        const item = Array.isArray(doc) ? doc[0] : doc
        if (!item?.confs) continue
        const editions = item.confs
          .filter((c) => Number(c.year) >= thisYear - 1)
          .map((c) => ({
            year: Number(c.year),
            link: c.link ?? '',
            place: tidyPlace(c.place),
            date: c.date ?? '',
            timezone: c.timezone ?? '',
            rounds: (c.timeline ?? []).map((t) => ({
              abstract: dateOnly(t.abstract_deadline),
              deadline: dateOnly(t.deadline),
              time: timeOnly(t.deadline),
              noti: dateOnly(t.decision_deadline ?? t.notification ?? t.notification_date),
              comment: t.comment ?? '',
              // Everything else the list knows about this round, shown in the detail panel only.
            })),
          }))
          .sort((a, b) => a.year - b.year)
        if (editions.length) out[`${cat.name}/${file.slice(0, -4)}`] = { title: item.title ?? file, name: typeof item.description === 'string' ? item.description.trim() : '', editions }
      }
    }
    return out
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// ---------- run ----------
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // A day the list cannot be fetched leaves yesterday's file as it is.
  let ccfddl
  try {
    ccfddl = collectCcfddl()
  } catch (e) {
    console.error('ccfddl failed, keeping the previous file:', e.message)
    process.exit(1)
  }
  if (Object.keys(ccfddl).length < 50) {
    console.error(`ccfddl returned only ${Object.keys(ccfddl).length} conferences, keeping the previous file`)
    process.exit(1)
  }
  console.log('ccfddl conferences:', Object.keys(ccfddl).length)
  writeFileSync(new URL('ccfddl.json', DATA), JSON.stringify({ generatedAt: new Date().toISOString(), ccfddl }, null, 1))
}
