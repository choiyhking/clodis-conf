import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { buildRows, describeChange, fromReadings, shareOwners, syncTargets, todayStr, topicsOf, uid } from './logic'
import type { AutoData, Coll, Conf, Data, Deadline, LogEntry, SiteReadings, Row } from './types'

/**
 * Two storage back-ends behind one interface:
 *  - local    : VITE_LOCAL set ("npm run dev:local") or no Supabase env vars. Everything lives in this
 *               browser's localStorage (for trying changes out without touching the shared data).
 *  - supabase : VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY set. Shared by the whole lab.
 * Both store plain "collection + id + JSON document" records.
 */
const SB_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined
const SB_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const LOCAL = !!import.meta.env.VITE_LOCAL
export const supabase: SupabaseClient | null = !LOCAL && SB_URL && SB_KEY ? createClient(SB_URL, SB_KEY, { auth: { flowType: 'pkce' } }) : null
export const MODE = supabase ? 'supabase' : 'local'

const LS_KEY = 'labconf:data:v1'
const LS_ME = 'labconf:me'
const EMPTY: Data = { conferences: [], deadlines: [], papers: [], members: [], log: [], topics: [] }
const COLLS = Object.keys(EMPTY) as Coll[]
const PAGE = 1000 // rows asked for in one request
export const LOG_SHOWN = 200 // lines of the activity log that are read and shown

/** Local mode has no accounts; "?guest" in the address previews what a signed-out visitor sees. */
const PREVIEW_GUEST = !supabase && new URLSearchParams(location.search).has('guest')
export type Access = 'admin' | 'member' | null
/** Lab members sign in with Google; the database lets in the addresses the admin listed. */
export const signInGoogle = () =>
  supabase!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } })

/** What the public may see of a conference / deadline: no owner, no checker, no free-text note. */
const publicConf = (c: Conf): Conf => ({ ...c, owner: '' })
const publicDeadline = (d: Deadline): Deadline => ({ ...d, checkedBy: '', note: '' })

const getJson = async <T,>(path: string): Promise<T> => (await fetch(`./data/${path}`, { cache: 'no-cache' })).json()

/**
 * Local mode starts from a copy of what the site shows a visitor who is not signed in: the tracked
 * conferences and their deadlines, read once from the shared database and then kept in this browser.
 * Nothing is written back. Without the database's address it starts empty.
 */
export async function loadPublicCopy(): Promise<Data> {
  // The professor entry is a placeholder to rename in Lab settings.
  const d: Data = { ...EMPTY, conferences: [], deadlines: [], members: [{ id: 'professor', name: '교수님', role: 'Professor' }] }
  if (!SB_URL || !SB_KEY) return d
  try {
    const res = await fetch(`${SB_URL.replace(/\/$/, '')}/rest/v1/rpc/public_docs`, {
      method: 'POST',
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
    if (!res.ok) return d
    for (const doc of (await res.json()) as { coll: string; data: unknown }[]) {
      if (doc.coll === 'conferences') d.conferences.push(publicConf(doc.data as Conf))
      else if (doc.coll === 'deadlines') d.deadlines.push(publicDeadline(doc.data as Deadline))
    }
  } catch {}
  return d
}

interface Ctx {
  data: Data
  rows: Row[]
  auto: AutoData | null
  today: string
  ready: boolean
  error: string
  /** Why the last change was not stored (the database refused it, or could not be reached); '' when there is none. */
  unsaved: string
  dismissUnsaved: () => void
  me: string
  setMe: (name: string) => void
  session: string | null // signed-in email (supabase mode)
  /** Shared mode: 'admin' (keeps the list of who signs in), 'member' (on that list, or has an account), or null. */
  access: Access
  /** No access: deadlines only, read-only, and no names. */
  guest: boolean
  /** Google sign-in is switched on in Supabase (the button is hidden until it is). */
  google: boolean
  /** Signed in with a Google address the admin listed for a member: "me" is that member and cannot be switched. */
  locked: boolean
  save: <K extends Coll>(coll: K, doc: Data[K][number]) => Promise<void>
  remove: (coll: Coll, id: string) => Promise<void>
  /**
   * The research topics as the lab wants them: `names` in order (a new one is simply in it), and what happened to
   * those there were: renamed (`to` the new name) or removed (`to` ''), which goes onto every paper of the topic.
   */
  retopic: (names: string[], changes: { from: string; to: string }[]) => Promise<void>
  /** Store a whole set of data. `keep`: what it does not name stays (restoring a backup); otherwise it replaces everything this browser holds (local mode's start over). */
  replaceAll: (data: Data, keep?: boolean) => Promise<void>
  reload: () => Promise<void>
}
const StoreCtx = createContext<Ctx>(null as unknown as Ctx)
export const useStore = () => useContext(StoreCtx)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>(EMPTY)
  const [auto, setAuto] = useState<AutoData | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [unsaved, setUnsaved] = useState('')
  const [localMe, setLocalMe] = useState(() => localStorage.getItem(LS_ME) ?? '')
  const [session, setSession] = useState<string | null>(null)
  const [access, setAccess] = useState<Access>(null)
  const [linked, setLinked] = useState('') // member id this Google sign-in belongs to
  const [google, setGoogle] = useState(false)
  useEffect(() => {
    if (!supabase) return
    fetch(`${SB_URL}/auth/v1/settings`, { headers: { apikey: SB_KEY! } })
      .then((r) => r.json()).then((s) => setGoogle(s?.external?.google === true)).catch(() => {})
  }, [])
  const queue = useRef<Promise<void>>(Promise.resolve())
  const today = todayStr()

  const persistLocal = (d: Data) => localStorage.setItem(LS_KEY, JSON.stringify(d))

  const load = useCallback(async () => {
    try {
      setError('')
      // Collected dates: what the site-reading agent read off the conference sites.
      getJson<SiteReadings>('site-readings.json').then((r) => setAuto(fromReadings(r))).catch(() => setAuto(null))
      if (!supabase) {
        const raw = localStorage.getItem(LS_KEY)
        const d: Data = raw ? { ...EMPTY, ...JSON.parse(raw) } : await loadPublicCopy()
        if (!raw) persistLocal(d)
        setData(PREVIEW_GUEST ? { ...EMPTY, conferences: d.conferences.map(publicConf), deadlines: d.deadlines.map(publicDeadline) } : d)
      } else {
        const user = (await supabase.auth.getSession()).data.session?.user ?? null
        let role: Access = null
        if (user) {
          const { data: r, error } = await supabase.rpc('my_access')
          // Before access.sql is installed there is no such function: every account is a member, as before.
          role = error ? 'member' : ((r as Access) ?? null)
        }
        // A listed Google address belongs to one member.
        const mine = role ? (await supabase.rpc('my_member')).data : null
        setLinked(typeof mine === 'string' ? mine : '')
        setSession(user?.email || null)
        setAccess(role)
        if (!role) {
          // No access: only what the database hands to anyone — conferences and deadlines with the names removed.
          const { data: pub, error } = await supabase.rpc('public_docs')
          if (error) throw error
          const d: Data = { ...EMPTY, conferences: [], deadlines: [] }
          for (const doc of (pub ?? []) as { coll: string; data: unknown }[]) {
            if (doc.coll === 'conferences') d.conferences.push(publicConf(doc.data as Conf))
            else if (doc.coll === 'deadlines') d.deadlines.push(publicDeadline(doc.data as Deadline))
          }
          return setData(d)
        }
        // The database hands back a limited number of rows a request (1000 unless the project says otherwise) and
        // cuts the rest off without saying so. So what the site runs on is read page by page, in a fixed order,
        // until the count the database reports is reached. The activity log gains a line with every change and
        // only its latest lines are ever shown: those are all that is read.
        const d: Data = { conferences: [], deadlines: [], papers: [], members: [], log: [], topics: [] }
        const logLines = supabase.from('docs').select('data').eq('coll', 'log').order('updated_at', { ascending: false }).limit(LOG_SHOWN)
        for (let from = 0; ; ) {
          const { data: docs, error, count } = await supabase.from('docs').select('coll,id,data', { count: 'exact' })
            .neq('coll', 'log').order('coll').order('id').range(from, from + PAGE - 1)
          if (error) throw error
          for (const doc of docs ?? []) (d[doc.coll as Coll] as unknown[] | undefined)?.push(doc.data)
          from += docs?.length ?? 0
          if (!docs?.length || from >= (count ?? 0)) break
        }
        // A log that cannot be read is no reason to show nothing else.
        d.log = (((await logLines).data ?? []) as { data: LogEntry }[]).map((x) => x.data)
        setData(d)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setReady(true)
    }
  }, [])
  // One load at a time: signing in fires a reload of its own, which must not overtake the load already running.
  const reload = useCallback(() => (queue.current = queue.current.then(load)), [load])
  // A change the database did not take: the page had already shown it, so what is really stored is read again,
  // and the reason stays on screen until it is dismissed (reading again must not wipe it, as it does other errors).
  const refused = (why: string) => { setUnsaved(why); void reload() }

  useEffect(() => {
    reload()
    if (!supabase) return
    // Deferred: the auth client must not be called back into from inside its own event.
    const { data: sub } = supabase.auth.onAuthStateChange((event) => { if (event !== 'INITIAL_SESSION' && event !== 'TOKEN_REFRESHED') setTimeout(reload, 0) })
    const onFocus = () => reload() // pick up changes made by others
    window.addEventListener('focus', onFocus)
    return () => {
      sub.subscription.unsubscribe()
      window.removeEventListener('focus', onFocus)
    }
  }, [reload])

  // Who "me" is: a name picked from the member list and remembered by this browser, for everyone
  // (admin, password accounts, local mode). A name that is no longer on the list counts as not picked.
  // Someone signed in with a listed Google address is that member, whatever was picked before.
  const linkedName = data.members.find((m) => m.id === linked)?.name
  const locked = !!linkedName
  const me = linkedName ?? (data.members.some((m) => m.name === localMe) || !supabase ? localMe : '')

  const setMe = (name: string) => {
    if (locked) return
    localStorage.setItem(LS_ME, name)
    setLocalMe(name)
  }

  /** Activity-log entry for a change, or null when it isn't worth a line. */
  const logEntry = (coll: Coll, prev: unknown, next: unknown): LogEntry | null => {
    if (coll === 'log') return null
    const text = describeChange(coll, prev, next, data)
    return text ? { id: uid(), at: new Date().toISOString(), by: me || session || 'unknown', text } : null
  }

  const guest = supabase ? !access : PREVIEW_GUEST

  const save: Ctx['save'] = async (coll, doc) => {
    if (guest) return
    const entry = logEntry(coll, (data[coll] as { id: string }[]).find((x) => x.id === doc.id), doc)
    setData((prev) => {
      const list = prev[coll] as { id: string }[]
      const next = list.some((x) => x.id === doc.id) ? list.map((x) => (x.id === doc.id ? doc : x)) : [...list, doc]
      const d = { ...prev, [coll]: next, ...(entry ? { log: [...prev.log, entry] } : {}) } as Data
      if (!supabase) persistLocal(d)
      return d
    })
    if (supabase) {
      const stamp = { updated_at: new Date().toISOString(), updated_by: session ?? me }
      const { error } = await supabase
        .from('docs')
        .upsert([{ coll, id: doc.id, data: doc, ...stamp }, ...(entry ? [{ coll: 'log', id: entry.id, data: entry, ...stamp }] : [])])
      if (error) refused(error.message)
    }
  }

  const remove: Ctx['remove'] = async (coll, id) => {
    if (guest) return
    const entry = logEntry(coll, (data[coll] as { id: string }[]).find((x) => x.id === id), undefined)
    setData((prev) => {
      const d = { ...prev, [coll]: (prev[coll] as { id: string }[]).filter((x) => x.id !== id), ...(entry ? { log: [...prev.log, entry] } : {}) } as Data
      if (!supabase) persistLocal(d)
      return d
    })
    if (supabase) {
      const { error } = await supabase.from('docs').delete().eq('coll', coll).eq('id', id)
      if (error) return refused(error.message)
      if (entry) await supabase.from('docs').upsert({ coll: 'log', id: entry.id, data: entry, updated_at: entry.at, updated_by: session ?? me })
    }
  }

  // A topic is the name its papers carry, and the list of topics keeps their order (and those no paper has yet).
  // A rename is that name changed on each paper; all of it is stored in one go, so that a topic is never left half
  // renamed, with one line in the log for each thing done.
  const retopic: Ctx['retopic'] = async (names, changes) => {
    if (guest) return
    const to = new Map(changes.filter((c) => c.from && c.from !== c.to).map((c) => [c.from, c.to]))
    const moved = data.papers.filter((p) => to.has(p.group)).map((p) => ({ ...p, group: to.get(p.group)! }))
    const before = topicsOf(data)
    const at = new Date().toISOString()
    const line = (text: string): LogEntry => ({ id: uid(), at, by: me || session || 'unknown', text })
    const count = (from: string) => { const n = data.papers.filter((p) => p.group === from).length; return n ? ` (${n} paper${n > 1 ? 's' : ''})` : '' }
    const added = names.filter((n) => !before.includes(n) && ![...to.values()].includes(n))
    const stay = (list: string[], other: string[]) => list.filter((n) => other.includes(n))
    const renamed = before.map((n) => (to.has(n) ? to.get(n)! : n)).filter(Boolean)
    const entries = [
      ...[...to].map(([from, name]) => line(name ? `Topic "${from}" renamed to "${name}"${count(from)}` : `Topic "${from}" removed${count(from)}`)),
      ...added.map((n) => line(`Topic "${n}" added`)),
      ...(stay(renamed, names).join('\n') !== stay(names, renamed).join('\n') ? [line('Topics put in a new order')] : []),
    ]
    if (!entries.length) return
    const list = { id: 'list', names }
    const byId = new Map(moved.map((p) => [p.id, p]))
    setData((prev) => {
      const d = { ...prev, papers: prev.papers.map((p) => byId.get(p.id) ?? p), topics: [list], log: [...prev.log, ...entries] }
      if (!supabase) persistLocal(d)
      return d
    })
    if (supabase) {
      const stamp = { updated_at: at, updated_by: session ?? me }
      const { error } = await supabase.from('docs').upsert([
        { coll: 'topics', id: list.id, data: list, ...stamp },
        ...moved.map((p) => ({ coll: 'papers', id: p.id, data: p, ...stamp })),
        ...entries.map((e) => ({ coll: 'log', id: e.id, data: e, ...stamp })),
      ])
      if (error) refused(error.message)
    }
  }

  const replaceAll: Ctx['replaceAll'] = async (d, keep = false) => {
    if (guest) return
    const full = { ...EMPTY, ...d }
    if (!supabase) {
      // Kept: an item of the same id is overwritten where it stands, a new one goes to the end, the rest is untouched
      const merged = (coll: Coll) => {
        const mine = data[coll] as { id: string }[], theirs = new Map((full[coll] as { id: string }[]).map((x) => [x.id, x]))
        const seen = new Set(mine.map((x) => x.id))
        return [...mine.map((x) => theirs.get(x.id) ?? x), ...[...theirs.values()].filter((x) => !seen.has(x.id))]
      }
      const next = keep ? (Object.fromEntries(COLLS.map((coll) => [coll, merged(coll)])) as unknown as Data) : full
      persistLocal(next)
      setData(next)
      return
    }
    const now = new Date().toISOString()
    const docs = COLLS.flatMap((coll) =>
      (full[coll] as { id: string }[]).map((doc) => ({ coll, id: doc.id, data: doc, updated_at: now, updated_by: session ?? me })),
    )
    for (let i = 0; i < docs.length; i += 200) {
      const { error } = await supabase.from('docs').upsert(docs.slice(i, i + 200))
      if (error) return refused(error.message)
    }
    await reload()
  }

  // Owners: the conferences are shared out evenly among the MS, MS/PhD and PhD students, and shared out again whenever
  // a conference or a student is added or removed. A short wait lets a change made of several saves (a rename) finish first.
  useEffect(() => {
    if (!ready || guest) return
    const t = setTimeout(async () => {
      const moved = shareOwners(data.conferences, data.members)
      if (!moved.length) return
      const who = [...new Set(moved.map((c) => c.owner))].filter(Boolean)
      const count = `${moved.length} conference${moved.length > 1 ? 's' : ''}`
      const entry: LogEntry = { id: uid(), at: new Date().toISOString(), by: me || session || 'unknown',
        text: who.length ? `Owners shared out again: ${count} to ${who.join(', ')}` : `Owner taken off ${count}: no longer on the member list` }
      const byId = new Map(moved.map((c) => [c.id, c]))
      setData((prev) => {
        const d = { ...prev, conferences: prev.conferences.map((c) => (byId.has(c.id) ? { ...c, owner: byId.get(c.id)!.owner } : c)), log: [...prev.log, entry] }
        if (!supabase) persistLocal(d)
        return d
      })
      if (supabase) {
        const stamp = { updated_at: entry.at, updated_by: session ?? me }
        const { error } = await supabase.from('docs').upsert([...moved.map((c) => ({ coll: 'conferences', id: c.id, data: c, ...stamp })), { coll: 'log', id: entry.id, data: entry, ...stamp }])
        if (error) refused(error.message)
      }
    }, 1500)
    return () => clearTimeout(t)
  }, [ready, guest, data.conferences, data.members])

  // Older data may still carry the retired 'idea' / 'dropped' statuses; show those papers as researching.
  useEffect(() => {
    const retired = (s: string) => s === 'idea' || s === 'dropped'
    if (data.papers.some((p) => retired(p.status)))
      setData((d) => ({ ...d, papers: d.papers.map((p) => (retired(p.status) ? { ...p, status: 'research' as const } : p)) }))
  }, [data.papers])

  const rows = useMemo(() => buildRows(data.conferences, data.deadlines, auto, today), [data, auto, today])

  // What the pages see: papers whose target date has moved follow it.
  const view = useMemo(() => {
    const papers = syncTargets(data.papers, rows)
    return papers === data.papers ? data : { ...data, papers }
  }, [data, rows])

  return (
    <StoreCtx.Provider value={{ data: view, rows, auto, today, ready, error, unsaved, dismissUnsaved: () => setUnsaved(''), me, setMe, session, access, guest, google, locked, save, remove, retopic, replaceAll, reload }}>
      {children}
    </StoreCtx.Provider>
  )
}
