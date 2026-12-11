// What does the lab track?   node scripts/tracked.mjs
// The conferences and deadlines people edit on the site live in the shared database and nowhere else, so the
// daily scripts ask it: a conference added on the site is collected and read from the next run on.
// (public/data/grades.json is the KIISE and BK grade list; what is tracked is not in any file.)
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// The site's public address and key: from the environment (GitHub Actions) or .env.local (a lab computer).
function settings() {
  const env = { ...process.env }
  try {
    for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(VITE_SUPABASE_URL|VITE_SUPABASE_ANON_KEY)\s*=\s*(.*?)\s*$/)
      if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  } catch {}
  return { url: env.VITE_SUPABASE_URL, key: env.VITE_SUPABASE_ANON_KEY }
}

async function fetchSite() {
  const { url, key } = settings()
  if (!url || !key) throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set (environment or .env.local)')
  // public_docs() is what a visitor who is not signed in sees: conferences and deadlines, without names.
  const res = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/public_docs`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const rows = await res.json()
  const byId = (a, b) => (a.id < b.id ? -1 : 1)
  const confs = rows
    .filter((r) => r.coll === 'conferences' && typeof r.id === 'string' && /^[\p{L}\p{N}][\p{L}\p{N}-]*$/u.test(r.id) && r.data?.acronym)
    .map((r) => ({ ...r.data, id: r.id }))
    .sort(byId)
  if (!confs.length) throw new Error('the database returned no conferences')
  const ids = new Set(confs.map((c) => c.id))
  const deadlines = rows
    .filter((r) => r.coll === 'deadlines' && ids.has(r.data?.confId))
    .map((r) => ({ ...r.data, id: r.id }))
    .sort(byId)
  return { confs, deadlines }
}

// { confs, deadlines }, or null when the database cannot be reached (the reason goes to stderr, so a
// script's JSON output stays clean). Callers decide what a day without the list means for them.
export async function siteData() {
  try {
    return await fetchSite()
  } catch (e) {
    console.error(`tracked conferences: the shared database could not be read (${e.message})`)
    return null
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const site = await siteData()
  if (!site) process.exit(1)
  console.log(`${site.confs.length} tracked conferences, ${site.deadlines.length} deadlines`)
}
