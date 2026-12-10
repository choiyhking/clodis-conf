// Which conferences does the lab track?
// The list people edit on the site lives in the shared database, so that is asked first: a conference added
// on the site is collected and read from the next run on. When the database cannot be reached (no address
// configured, no network), the conferences marked "tracked" in public/data/conferences.json are used instead.
import { readFileSync } from 'node:fs'

const DATA = new URL('../public/data/', import.meta.url)

function fromFile() {
  try {
    return JSON.parse(readFileSync(new URL('conferences.json', DATA), 'utf8')).filter((c) => c.tracked)
  } catch {
    return []
  }
}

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

async function fromDatabase() {
  const { url, key } = settings()
  if (!url || !key) return null
  // public_docs() is what a visitor who is not signed in sees: conferences and deadlines, without names.
  const res = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/public_docs`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const rows = await res.json()
  const confs = rows
    .filter((r) => r.coll === 'conferences' && typeof r.id === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(r.id) && r.data?.acronym)
    .map((r) => ({ ...r.data, id: r.id }))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
  return confs.length ? confs : null
}

// { confs, source }: source is 'database' or 'file'. Notes go to stderr, so a script's JSON output stays clean.
export async function trackedConfs() {
  try {
    const confs = await fromDatabase()
    if (confs) return { confs, source: 'database' }
    console.error('tracked conferences: database not configured or empty, using conferences.json')
  } catch (e) {
    console.error(`tracked conferences: database not reachable (${e.message}), using conferences.json`)
  }
  return { confs: fromFile(), source: 'file' }
}

// Ids a research.json entry may use: tracked in the database or in the file.
export async function trackedIds() {
  const { confs } = await trackedConfs()
  return new Set([...confs, ...fromFile()].map((c) => c.id))
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const { confs, source } = await trackedConfs()
  console.log(`${confs.length} tracked conferences (from the ${source})`)
}
