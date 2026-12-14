import { ROLES, type AutoData, type Coll, type Conf, type Data, type Deadline, type Member, type Paper, type PaperStatus, type PaperTarget, type Round, type Row, SiteReadings } from './types'

export const APP_NAME = 'CLODIS Conf'
export const LAB_NAME = 'Cloud & Distributed Systems Lab'

// ---------- dates ----------
const DAY = 86400000
export const toMs = (d: string) => Date.parse(d + 'T00:00:00Z')
export const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const addDays = (d: string, n: number) => fromMs(toMs(d) + n * DAY)
/** Same calendar date n years later (Feb 29 falls back to Feb 28). */
export function addYears(d: string, n: number) {
  const y = Number(d.slice(0, 4)) + n
  const rest = d.slice(4) === '-02-29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? '-02-28' : d.slice(4)
  return `${y}${rest}`
}
export const diffDays = (a: string, b: string) => Math.round((toMs(a) - toMs(b)) / DAY)
export function todayStr() {
  const n = new Date()
  const p = (x: number) => String(x).padStart(2, '0')
  return `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}`
}
/** A real calendar day written as YYYY-MM-DD. 2026-02-31 is not one. */
export const isDate = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
}
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** Every date in the UI is shown as ISO 2026-11-17; this only blanks out missing values. */
export const fmt = (d: string) => (isDate(d) ? d : '')
export const fmtShort = fmt
/** An accepted paper's dates: camera-ready and whatever else its authors add. Nothing is filled in for them. */
export const paperOwnDates = (p: Paper) => {
  if (p.status !== 'accepted' || !p.target) return []
  return p.after ?? []
}
/**
 * When a paper under review expects its result: the conference's notification date, unless this paper has its
 * own (a revision is decided later than everyone else's notification).
 */
export const resultDueOf = (p: Paper) => (p.status === 'submitted' && isDate(p.resultDue ?? '') ? p.resultDue! : p.target?.noti ?? '')
/** What a paper in revision still has to do before its result: hand in the revision. */
export const nextStepOf = (p: Paper, today: string) =>
  p.status === 'submitted' && p.target && p.revision && isDate(p.revisionDue ?? '') && p.revisionDue! >= today ? { label: 'Revision due', date: p.revisionDue! } : undefined
/**
 * Research areas: the sub-field codes of the KIISE list of recognised conferences (2024), with what each
 * stands for. The list itself gives only the codes; the names are ours.
 */
export const AREAS: Record<string, string> = {
  ML: 'Machine Learning and AI',
  NLP: 'Natural Language and Speech Processing',
  CV: 'Computer Vision',
  Robot: 'Robotics',
  Bio: 'Bioinformatics',
  OS: 'Operating Systems, Storage and Real-Time Systems',
  HPC: 'High-Performance, Parallel and Distributed Computing',
  Net: 'Networking and Mobile Systems',
  Arch: 'Computer Architecture and Design Automation',
  Sec: 'Security and Privacy',
  DB: 'Databases',
  DM: 'Data Mining, Information Retrieval and Web',
  SE: 'Software Engineering and Services',
  PL: 'Programming Languages and Verification',
  Alg: 'Algorithms and Theory',
  CGI: 'Graphics, Visualization and Human-Computer Interaction',
}
export const areaName = (a: string) => AREAS[a] ?? a
export const monthTitle = (ym: string) => `${MONTHS_LONG[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`
export function countdown(deadline: string, today: string) {
  const n = diffDays(deadline, today)
  return n === 0 ? 'Today' : n > 0 ? `${n}d` : 'Closed'
}

// ---------- timezones ----------
/** Hours from UTC for the zone names deadline sources use: "AoE", "UTC-12", "UTC+8", "UTC". null if unknown. */
const NAMED_ZONES: Record<string, string> = {
  PT: 'America/Los_Angeles', ET: 'America/New_York', CT: 'America/Chicago', MT: 'America/Denver',
  CET: 'Europe/Paris', CEST: 'Europe/Paris', BST: 'Europe/London', JST: 'Asia/Tokyo', KST: 'Asia/Seoul',
}
const FIXED_ZONES: Record<string, number> = { AOE: -12, PST: -8, PDT: -7, MST: -7, MDT: -6, EST: -5, EDT: -4, HST: -10 }

/**
 * Hours from UTC for the zone names deadline sources use: "AoE", "UTC-12", "UTC+8", "PT", "EST"…
 * Zones with daylight saving (PT, ET…) depend on the date, so it has to be passed. null if unknown.
 */
export function tzOffset(tz: string, date: string): number | null {
  const t = tz.trim().toUpperCase()
  if (t in FIXED_ZONES) return FIXED_ZONES[t]
  const m = t.match(/^(?:UTC|GMT)\s*([+-]\d{1,2})?$/)
  if (m) return Number(m[1] ?? 0)
  const zone = NAMED_ZONES[t]
  if (!zone || !isDate(date)) return null
  // Ask the browser what that zone's offset is on that day, e.g. "GMT-8" in winter and "GMT-7" in summer.
  const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' })
    .formatToParts(new Date(date + 'T12:00:00Z'))
    .find((p) => p.type === 'timeZoneName')?.value
  const off = part?.match(/GMT([+-]\d{1,2})?/)
  return off ? Number(off[1] ?? 0) : null
}
/** A deadline given as date + time in some zone, expressed in Korean time: "2026-11-18 20:59". */
export function toKST(date: string, time: string, tz: string): string {
  const off = tzOffset(tz, date)
  if (off === null || !isDate(date) || !/^\d{2}:\d{2}$/.test(time)) return ''
  const ms = Date.parse(`${date}T${time}:00Z`) - off * 3600000 + 9 * 3600000
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ')
}

const HOUR = 3600000
/**
 * The exact moment a deadline closes. With a stated time and zone that is used; otherwise the deadline is
 * taken as 23:59 Anywhere on Earth — the usual convention and the latest it can be, so a deadline is never
 * shown as closed while it might still be open.
 */
export function closesAt(date: string, time?: string, tz?: string): { at: number; exact: boolean } {
  const stated = !!time && /^\d{2}:\d{2}$/.test(time)
  const off = tz ? tzOffset(tz, date) : null
  // A zone without a time of day (the page says "AoE" and nothing more): the end of that day in that zone, not exact.
  if (off === null || !stated) return { at: Date.parse(`${date}T23:59:00Z`) - (off ?? -12) * HOUR, exact: false }
  return { at: Date.parse(`${date}T${time}:00Z`) - off * HOUR, exact: true }
}
/** "Closed", hours and minutes once less than a day is left ("18h 05m"), otherwise whole days ("12d"). */
export function timeLeft(at: number, now: number): { text: string; tone: 'closed' | 'urgent' | 'hot' | 'warm' | 'calm' } {
  const ms = at - now
  if (ms <= 0) return { text: 'Closed', tone: 'closed' }
  const hours = ms / HOUR
  // Hours always come with minutes ("7h 05m"), so "7h" is never misread as "7d".
  if (hours < 24) {
    const mins = Math.max(1, Math.floor(ms / 60000))
    const h = Math.floor(mins / 60), m = mins % 60
    return { text: h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`, tone: 'urgent' }
  }
  const days = Math.floor(hours / 24)
  return { text: `${days}d`, tone: days <= 7 ? 'hot' : days <= 30 ? 'warm' : 'calm' }
}

// ---------- which round a paper is aimed at ----------
const rowsByConf = new WeakMap<Row[], Map<string, Row[]>>()
const confRows = (rows: Row[], confId: string): Row[] => {
  let m = rowsByConf.get(rows)
  if (!m) {
    m = new Map()
    for (const r of rows) m.set(r.confId, [...(m.get(r.confId) ?? []), r])
    rowsByConf.set(rows, m)
  }
  return m.get(confId) ?? []
}
const nearestTo = (list: Row[], date: string) =>
  [...list].sort((a, b) => Math.abs(diffDays(a.deadline, date)) - Math.abs(diffDays(b.deadline, date)))[0] as Row | undefined

/** What a paper keeps of the round it is aimed at: the round's name (edition, track, number) and its dates as they stood. */
export const targetOf = (r: Row): PaperTarget =>
  ({ confId: r.confId, label: rowLabel(r), deadline: r.deadline, noti: r.noti, year: r.year, track: r.track, seq: r.seq, of: r.of })
/** Whether two targets are the same round. */
export const sameRound = (a: PaperTarget | null | undefined, b: PaperTarget | null | undefined): boolean =>
  !!a && !!b && a.confId === b.confId &&
  (a.year != null && b.year != null
    ? a.year === b.year && (a.track ?? '') === (b.track ?? '') && a.seq === b.seq
    : a.deadline === b.deadline && a.label === b.label)

/**
 * The row a paper's target stands for, if it is among the rows.
 *
 * A target names its round: the conference, the edition, the track, and which round of that edition it is. The
 * date is not part of the name, so the row is found however far the date has moved (an extension, an estimate
 * replaced by the announced date). One case needs the date: the edition now has a different number of rounds
 * than when the target was saved (two rounds merged into one, a round added). Then "the second round" no longer
 * means the same thing, and the round of that edition nearest in date is taken.
 *
 * A target saved before rounds had names carries only the conference and the date, and is found by those.
 */
export function rowOfTarget(t: PaperTarget | null | undefined, rows: Row[]): Row | undefined {
  if (!t?.confId) return undefined
  const mine = confRows(rows, t.confId)
  if (t.year == null) {
    const sameDay = mine.filter((r) => r.deadline === t.deadline)
    return sameDay.find((r) => rowLabel(r) === t.label) ?? sameDay[0]
  }
  const edition = mine.filter((r) => r.year === t.year && r.track === (t.track ?? ''))
  if (!edition.length) return undefined
  return edition[0].of === t.of ? edition.find((r) => r.seq === t.seq) : nearestTo(edition, t.deadline)
}
/** Whether a paper's target is this row. */
export const aimsAt = (t: PaperTarget | null | undefined, r: Row, rows: Row[]): boolean => !!t && t.confId === r.confId && rowOfTarget(t, rows) === r

/**
 * Time left to the deadline a paper is aimed at, counted as the Deadlines table counts it: to the moment its row
 * closes. A date alone would call an AoE deadline closed through most of its last day in Korea. A target that has
 * no row (a venue that is not tracked) closes at 23:59 AoE of its date.
 */
export const targetLeft = (t: PaperTarget, rows: Row[], now: number) =>
  timeLeft(rowOfTarget(t, rows)?.at || closesAt(t.deadline).at, now).text

/** First day of a conference from free text such as "June 13-19, 2027" or "May 31 and June 2-4, 2026". */
export function eventStart(text: string): string {
  const m = text.match(/([A-Za-z]{3,9})\.?\s+(\d{1,2})/)
  const y = text.match(/20\d\d/)
  const month = m ? MONTHS.findIndex((x) => x.toLowerCase() === m[1].slice(0, 3).toLowerCase()) : -1
  if (!m || !y || month < 0) return ''
  return `${y[0]}-${String(month + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`
}

// ---------- labels ----------
/** "2/4" → "R2/4". Anything else is a named track ("Short Paper") and is shown as written. */
export const roundTag = (round: string) => (/^\d+\/\d+$/.test(round) ? `R${round}` : round)
const TRACK_NAMES: [RegExp, string][] = [[/short/i, 'Short Paper'], [/poster/i, 'Poster'], [/demo/i, 'Demo'], [/workshop/i, 'Workshop'], [/industr/i, 'Industry'], [/journal/i, 'Journal Track'], [/fast track|resubmission/i, 'Fast Track']]
const trackName = (s: string) => TRACK_NAMES.find(([re]) => re.test(s))?.[1] ?? s
/**
 * Splits a conference that is really a side track of another — "SIGIR (short)", "CCS Poster" — into the
 * venue and the track, so it reads the same as a track the collector reported ("WSDM" + "Short Paper").
 */
export function venueOf(acronym: string): { name: string; track: string } {
  const m = acronym.match(/^(.+?)\s*\((.+)\)$/) ?? acronym.match(/^(.+?)\s+(Poster|Demo|Workshop)$/i)
  return m ? { name: m[1], track: trackName(m[2]) } : { name: acronym, track: '' }
}
/**
 * The acronyms a search asks for exactly: what stands between double quotes, in lower case ('"sec" "ics"' is sec and
 * ics). A quote that is not closed yet counts, so the table does not jump about while one is being typed.
 */
export const quotedTerms = (q: string): string[] =>
  [...q.replace(/[\u201c\u201d\u201e\u201f]/g, '"').matchAll(/"([^"]*)(?:"|$)/g)].map((m) => m[1].trim().toLowerCase()).filter(Boolean)
/** Whether a conference is one of those: its acronym, as stored or as the table writes it, is exactly one of the terms. */
export const isNamed = (acronym: string, terms: string[]) => terms.includes(acronym.trim().toLowerCase()) || terms.includes(venueOf(acronym).name.toLowerCase())
const NUMBERED = /^\d+\/\d+$/
/** The side track a row belongs to ("Short Paper"), written in brackets after the venue; '' for the main track. */
export function rowTrack(r: { conf: Conf; round: string }): string {
  const named = r.round && !NUMBERED.test(r.round) ? trackName(r.round) : ''
  return [...new Set([venueOf(r.conf.acronym).track, named].filter(Boolean))].join(', ')
}
/** The numbered round of a row ("R2/4"), shown as a chip; '' when the venue has a single round. */
export const rowRound = (r: { round: string }) => (NUMBERED.test(r.round) ? roundTag(r.round) : '')
/** "WSDM (Short Paper)", "SIGMOD R2/4" */
export const rowLabel = (r: { conf: Conf; round: string }) => {
  const track = rowTrack(r), round = rowRound(r)
  return venueOf(r.conf.acronym).name + (track ? ` (${track})` : '') + (round ? ` ${round}` : '')
}
/** Timeline entries that are a separate track rather than another round of the main one. */
const SIDE_TRACK = /short|poster|workshop|demo|industr|tutorial|doctoral|journal|tool|artifact|optional abstract|fast track|resubmission/i
/**
 * Entries that are not a deadline for submitting a paper at all: ACL-family "commitment" dates only apply
 * to papers that already went through ARR review. They are left out entirely.
 */
const NOT_A_SUBMISSION = /commitment|reviewed papers only/i
/**
 * Only the main track is tracked. Side tracks a source lists next to it (short papers, posters, fast tracks…)
 * are left out; one we do submit to is added by hand as its own entry, e.g. "WSDM (short)".
 */
const OTHER_TRACK = /short|poster|workshop|demo|industr|tutorial|doctoral|journal|tools?|artifact|fast track|resubmission/i
export const STATUS_LABEL: Record<Row['status'], string> = { verified: 'Verified', auto: 'Auto', estimated: 'Estimated' }
/** What the status column says: a side track a member added is "Not tracked" (stored as verified, and never updated automatically). */
export const statusLabel = (r: Pick<Row, 'status' | 'added'>) => (r.added ? 'Not tracked' : STATUS_LABEL[r.status])
/** A site address as typed, made into one a link can open: "sosp.org" would otherwise open as a page of this site. */
export const siteUrl = (typed: string) => {
  const s = typed.trim()
  return !s || /^https?:\/\//i.test(s) ? s : 'https://' + s.replace(/^\/+/, '')
}
export const PAPER_STATUS: { key: PaperStatus; label: string }[] = [
  { key: 'research', label: 'Researching' },
  { key: 'writing', label: 'Writing' },
  { key: 'submitted', label: 'Under review' },
  // Accepted comes last, as on the board: the list reads towards it
  { key: 'rejected', label: 'Rejected' },
  { key: 'accepted', label: 'Accepted' },
]
export const paperStatusLabel = (s: PaperStatus) => PAPER_STATUS.find((x) => x.key === s)!.label
/** A paper is "researching" until it has a venue, and "in progress" once it does. Later stages are set by hand. */
export function settleStatus(p: Paper): Paper {
  if (p.status === 'research' && p.target) return { ...p, status: 'writing' }
  if (p.status === 'writing' && !p.target) return { ...p, status: 'research' }
  return p
}

// ---------- activity log ----------
const changed = <T extends object>(a: T, b: T, keys: (keyof T)[]) => keys.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
const arrow = (a: unknown, b: unknown) => `${a || '–'} → ${b || '–'}`

/** One human-readable line for a save or delete, or '' when nothing worth recording changed. */
export function describeChange(coll: Coll, prev: unknown, next: unknown, data: Data): string {
  const acr = (confId: string) => data.conferences.find((c) => c.id === confId)?.acronym ?? confId
  if (coll === 'deadlines') {
    const a = prev as Deadline | undefined, b = next as Deadline | undefined
    const d = (b ?? a)!
    const label = `${acr(d.confId)}${d.round ? ` ${roundTag(d.round)}` : ''} ${d.year}`
    if (!b) return `Deleted ${label} deadline (${a!.deadline})`
    if (!a) return `${b.status === 'verified' ? 'Verified' : 'Added'} ${label}: deadline ${b.deadline}`
    const keys = changed(a, b, ['abstract', 'deadline', 'noti', 'event', 'location', 'url', 'round', 'year', 'note'])
    const parts = keys.map((k) => `${k === 'noti' ? 'notification' : k} ${arrow(a[k], b[k])}`)
    if (parts.length) return `Changed ${label}: ${parts.join(', ')}`
    return b.checkedAt !== a.checkedAt || b.status !== a.status ? `Verified ${label} (deadline ${b.deadline})` : ''
  }
  if (coll === 'papers') {
    const a = prev as Paper | undefined, b = next as Paper | undefined
    const title = (b ?? a)!.title
    if (!b) return `Deleted paper "${title}"`
    if (!a) return `Added paper "${title}"${b.target ? ` targeting ${b.target.label}` : ''}`
    const parts: string[] = []
    if (a.status !== b.status) parts.push(`status ${arrow(paperStatusLabel(a.status), paperStatusLabel(b.status))}`)
    if (a.target?.label !== b.target?.label || a.target?.deadline !== b.target?.deadline) parts.push(`target ${arrow(a.target?.label, b.target?.label)}`)
    const other = changed(a, b, ['title', 'group', 'members', 'start', 'note', 'links']).map((k) => (k === 'group' ? 'topic' : k === 'members' ? 'people' : k))
    if (other.length) parts.push(`edited ${other.join(', ')}`)
    return parts.length ? `"${title}": ${parts.join('; ')}` : ''
  }
  if (coll === 'conferences') {
    const a = prev as Conf | undefined, b = next as Conf | undefined
    if (!b) return `Stopped tracking ${a!.acronym}`
    if (!a) return `Started tracking ${b.acronym}`
    const keys = changed(a, b, ['acronym', 'name', 'area', 'kiise', 'bk', 'blind', 'owner', 'ccfddl'])
    return keys.length ? `Changed ${b.acronym}: ${keys.map((k) => `${k} ${arrow(a[k], b[k])}`).join(', ')}` : ''
  }
  if (coll === 'members') {
    const a = prev as Member | undefined, b = next as Member | undefined
    if (!b) return `Removed member ${a!.name}`
    if (!a) return `Added member ${b.name}${b.role ? ` (${b.role})` : ''}`
    const keys = changed(a, b, ['name', 'role'])
    return keys.length ? `Changed member ${a.name}: ${keys.map((k) => `${k} ${arrow(a[k], b[k])}`).join(', ')}` : ''
  }
  return ''
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

// ---------- people ----------
// Alumni come last, after members whose role is not set yet.
export const roleRank = (role: string) => {
  if (role === 'Alumni') return ROLES.length + 1
  const i = ROLES.indexOf(role as (typeof ROLES)[number])
  return i < 0 ? ROLES.length : i
}
/**
 * The id a conference is stored under: its acronym in lower case, letters and digits of any script kept
 * ("S&P" → "snp", "한국학회" stays as it is), anything else a hyphen. The grade list's ids are made the same way.
 */
export const idOf = (s: string) => s.toLowerCase().replace(/&/g, 'n').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
/** Conferences the two lists write differently: grade-list id → ccfddl key. */
const CCFDDL_SAME_AS: Record<string, string> = {
  csf: 'SC/csfw', europar: 'DS/europar', 'fast-software-encryption': 'SC/fse', 'ifip-sec': 'SC/sec',
  kdd: 'DB/sigkdd', pkdd: 'DB/pkdd', ubicomp: 'HI/ubicomp',
}
/** Same acronym, another conference: the grade list's SAC is Applied Computing, ccfddl's is Selected Areas in Cryptography. */
const CCFDDL_NOT: Record<string, string> = { sac: 'SC/sac' }
/**
 * The ccfddl entry of a conference on the grade list, '' when ccfddl does not have it. ccfddl may put a society
 * in front ("IEEE/ACM CGO" is the grade list's "cgo"), and of two entries with one acronym (FSE) the one of
 * that name is taken.
 */
export function ccfddlOfGrade(g: { id: string; name: string }, catalog: { key: string; title: string; name: string }[]): string {
  const same = CCFDDL_SAME_AS[g.id]
  if (same) return catalog.some((x) => x.key === same) ? same : ''
  const hits = catalog.filter((x) => x.key !== CCFDDL_NOT[g.id] && (idOf(x.title) === g.id || idOf(x.title.replace(/^(IEEE\/ACM|ACM\/IEEE|ACM|IEEE)\s+/i, '')) === g.id))
  if (hits.length <= 1) return hits[0]?.key ?? ''
  const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]+/g) ?? [])
  const mine = words(g.name)
  const overlap = (s: string) => [...words(s)].filter((w) => mine.has(w)).length
  return [...hits].sort((a, b) => overlap(b.name) - overlap(a.name))[0].key
}
export const sortMembers = (ms: Member[]) => [...ms].sort((a, b) => roleRank(a.role) - roleRank(b.role) || a.name.localeCompare(b.name))
/**
 * The order of one column of the Research board, what needs attention first on top. Researching: started longest
 * ago. Writing: the nearest target deadline. Under review: the nearest date on its card, the revision due while one
 * is to be handed in, else the result. Accepted and Rejected: the latest result. A paper without that date goes
 * last; ties go by title.
 */
export function sortBoard(ps: Paper[], status: PaperStatus, today: string): Paper[] {
  const decided = (p: Paper) => p.history.map((h) => h.date).filter(Boolean).sort().pop() ?? ''
  const key = (p: Paper) =>
    status === 'research' ? p.start : status === 'writing' ? p.target?.deadline ?? '' : status === 'submitted' ? nextStepOf(p, today)?.date ?? resultDueOf(p) : decided(p)
  const latestFirst = status === 'accepted' || status === 'rejected'
  return [...ps].sort((a, b) => {
    const x = key(a) || '', y = key(b) || ''
    if (!x !== !y) return x ? -1 : 1
    return (latestFirst ? y.localeCompare(x) : x.localeCompare(y)) || a.title.localeCompare(b.title)
  })
}
/** A paper's links, including the single link older data stored. */
export const paperLinks = (p: Paper): string[] => p.links ?? (p.link ? [p.link] : [])

/** Stable hue per name so a person keeps the same avatar colour everywhere. */
export function hue(name: string) {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}
/** Korean names read better as the given name (last two syllables); Latin names as initials. */
export function initials(name: string) {
  const n = name.trim()
  if (/[가-힣]/.test(n)) return n.length > 2 ? n.slice(-2) : n
  return n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
}

// ---------- places ----------
const COUNTRY: Record<string, string> = {
  usa: 'US', us: 'US', 'united states': 'US', uk: 'GB', 'united kingdom': 'GB', england: 'GB', scotland: 'GB', wales: 'GB',
  italy: 'IT', netherlands: 'NL', 'south korea': 'KR', korea: 'KR', france: 'FR', germany: 'DE', australia: 'AU', au: 'AU',
  singapore: 'SG', greece: 'GR', czechia: 'CZ', 'czech republic': 'CZ', belgium: 'BE', canada: 'CA', japan: 'JP', hungary: 'HU',
  china: 'CN', denmark: 'DK', ireland: 'IE', india: 'IN', poland: 'PL', morocco: 'MA', vietnam: 'VN', macau: 'MO', macao: 'MO',
  'new zealand': 'NZ', sweden: 'SE', 'hong kong': 'HK', spain: 'ES', portugal: 'PT', austria: 'AT', switzerland: 'CH',
  brazil: 'BR', mexico: 'MX', taiwan: 'TW', thailand: 'TH', uae: 'AE', 'united arab emirates': 'AE', turkey: 'TR', 'türkiye': 'TR',
  norway: 'NO', finland: 'FI', israel: 'IL', chile: 'CL', argentina: 'AR', malaysia: 'MY', indonesia: 'ID', 'south africa': 'ZA',
  egypt: 'EG', croatia: 'HR', cyprus: 'CY', malta: 'MT', luxembourg: 'LU', romania: 'RO', estonia: 'EE', slovenia: 'SI',
  'saudi arabia': 'SA', qatar: 'QA', philippines: 'PH', colombia: 'CO', peru: 'PE', iceland: 'IS', bulgaria: 'BG', serbia: 'RS',
}
const US_STATES =
  'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' ')
const US_STATE_NAMES = /\b(california|texas|georgia|massachusetts|colorado|washington|florida|hawaii|utah|virginia|new york|illinois|ohio|oregon|arizona|nevada|pennsylvania|michigan|minnesota|maryland|louisiana|tennessee|north carolina)\b/i

/** Flag emoji for a free-text location, or '' when the country can't be told. */
export function flagOf(location: string): string {
  if (!location) return ''
  if (/virtual|online/i.test(location)) return '🌐'
  // Held in several cities at once ("Sydney, Australia; Atlanta, USA; Paris, France"): the flag of the first
  location = location.split(';')[0]
  const parts = location.split(',').map((p) => p.trim()).filter(Boolean)
  let code = ''
  for (let i = parts.length - 1; i >= 0 && !code; i--) {
    const p = parts[i]
    code = COUNTRY[p.toLowerCase().replace(/\s+sar$/, '')] ?? (US_STATES.includes(p) ? 'US' : '')
  }
  if (!code) {
    const lower = location.toLowerCase()
    code = Object.entries(COUNTRY).find(([name]) => name.length > 3 && lower.includes(name))?.[1] ?? (US_STATE_NAMES.test(location) ? 'US' : '')
  }
  return code ? String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : ''
}

// ---------- merging collected data into rows ----------
export const autoSig = (a: Round) => [a.abstract, a.deadline, a.noti].join('|')
/** The same with the closing time, so a time that changes on its own is noticed too. */
export const autoSigTimed = (a: Round) => autoSig(a) + (a.time ? `|${a.time} ${a.tz ?? ''}`.trimEnd() : '')
/** Which of a row's three dates the collector now reads differently, with the collected values. */
export const diffParts = (r: Row) =>
  !r.autoDiff ? [] : [
    ...([['Abstract', r.abstract, r.autoDiff.abstract], ['Submission', r.deadline, r.autoDiff.deadline], ['Notification', r.noti, r.autoDiff.noti]] as const)
      .filter(([, mine, theirs]) => theirs && theirs !== mine)
      .map(([label, , value]) => ({ label, value: value as string })),
    ...(r.autoDiff.clock ? [{ label: 'Closing time', value: `${r.autoDiff.time} ${r.autoDiff.tz || 'AoE'}` }] : []),
  ]
/**
 * What the pages show of each paper's target: the dates and the name of its round as they are now. The paper
 * follows its round by name (see rowOfTarget), so an extension, a corrected date or an estimate replaced by the
 * announced one all carry over. Papers with a result keep what they were sent to.
 *
 * A paper still being written whose whole edition is no longer listed (it was aimed at an estimate for a year the
 * conference then skipped) moves to the round of that conference and track nearest in date.
 */
export function syncTargets(papers: Paper[], rows: Row[]): Paper[] {
  let touched = false
  const out = papers.map((p) => {
    const t = p.target
    if (!t?.confId || (p.status !== 'writing' && p.status !== 'submitted')) return p
    let r = rowOfTarget(t, rows)
    if (!r && p.status === 'writing' && t.year != null) r = nearestTo(confRows(rows, t.confId).filter((x) => x.track === (t.track ?? '')), t.deadline)
    if (!r) return p
    const now = targetOf(r)
    if ((Object.keys(now) as (keyof PaperTarget)[]).every((k) => now[k] === t[k])) return p
    touched = true
    return { ...p, target: now }
  })
  return touched ? out : papers
}

/**
 * Pairs two lists of dates, each in date order, without crossing. The shorter list is paired in full, and among
 * the ways of doing that the one with the smallest total gap in days is taken. With lists of the same length this
 * is first with first, second with second, however far the dates lie apart. Returns index pairs [a, b].
 */
export function alignDates(a: string[], b: string[]): [number, number][] {
  if (a.length > b.length) return alignDates(b, a).map(([i, j]) => [j, i] as [number, number])
  const m = a.length, n = b.length
  const gap = (i: number, j: number) => Math.abs(diffDays(a[i], b[j]))
  // cost[i][j]: the smallest total gap when the first i dates of a are paired within the first j dates of b
  const cost = Array.from({ length: m + 1 }, (_, i) => Array<number>(n + 1).fill(i ? Infinity : 0))
  for (let i = 1; i <= m; i++) for (let j = i; j <= n; j++) cost[i][j] = Math.min(cost[i - 1][j - 1] + gap(i - 1, j - 1), cost[i][j - 1])
  const pairs: [number, number][] = []
  for (let i = m, j = n; i > 0; j--) {
    if (j > i && cost[i][j] === cost[i][j - 1]) continue
    pairs.push([i - 1, j - 1])
    i--
  }
  return pairs.reverse()
}
const byDeadline = (a: { deadline: string }, b: { deadline: string }) => a.deadline.localeCompare(b.deadline)

/**
 * Puts what the site-reading agent read off the conference sites next to the collected ccfddl list.
 * Entries that are not well-formed are dropped.
 */
export function withSiteReadings(auto: AutoData, readings: SiteReadings | null): AutoData {
  if (!readings?.confs) return auto
  const site: NonNullable<AutoData['site']> = {}
  const web = (u: unknown) => typeof u === 'string' && /^https?:\/\//i.test(u)
  for (const [confId, editions] of Object.entries(readings.confs)) {
    for (const e of Array.isArray(editions) ? editions : []) {
      // A page that says its dates are "AoE" without a clock time: the zone is known, the time of day is not.
      const aoe = (Array.isArray(e.evidence) ? e.evidence : []).some((l) => /AoE|anywhere on earth/i.test(String(l)))
      const rounds = (Array.isArray(e.rounds) ? e.rounds : []).filter((r) => isDate(r.deadline)).map((r) => {
        const time = /^\d\d:\d\d$/.test(r.time ?? '') ? r.time : undefined
        return {
          abstract: isDate(r.abstract) ? r.abstract : '',
          deadline: r.deadline,
          noti: isDate(r.noti) ? r.noti : '',
          time,
          tz: typeof r.tz === 'string' && r.tz ? r.tz.slice(0, 12) : aoe ? 'AoE' : undefined,
        }
      })
      // An edition with no dates yet is still worth keeping when its site already names the place or the days.
      if ((!rounds.length && !e.place && !e.eventStart) || !Number.isInteger(e.year) || !web(e.url)) continue
      const mine = (site[confId] ?? []).filter((x) => x.year !== e.year)
      site[confId] = [...mine, { year: e.year, url: e.url, rounds, evidence: (Array.isArray(e.evidence) ? e.evidence : []).map((l) => String(l).slice(0, 260)).slice(0, 16), fetchedAt: isDate(e.checkedAt) ? e.checkedAt : '', place: typeof e.place === 'string' ? e.place.replace(/[\r\n<>]/g, ' ').trim().slice(0, 80) : '', event: e.eventStart && isDate(e.eventStart) ? e.eventStart : '' }].sort((a, b) => a.year - b.year)
    }
  }
  return { ...auto, site }
}

interface Collected {
  year: number
  link: string
  place: string
  event: string // first day of the conference, '' when unknown
  rounds: (Round & { sources: string[]; evidence: string[]; tz: string })[]
}

/**
 * One list of editions per conference from the collectors.
 * What the site-reading agent read on the official page comes first: its rounds are the edition's rounds, and
 * ccfddl only fills what the page did not state (a date, the place, the conference dates). A round only
 * ccfddl lists is left out: the page is read again every day, so a round it announces is here the day after.
 * Where the agent read no rounds, ccfddl is the source.
 */
export function collected(conf: Conf, auto: AutoData): Collected[] {
  const ccf = (conf.ccfddl && auto.ccfddl[conf.ccfddl]?.editions) || []
  const site = auto.site?.[conf.id] ?? []
  const years = [...new Set([...ccf.map((e) => e.year), ...site.map((e) => e.year)])].sort()
  const out: Collected[] = []
  for (const year of years) {
    const c = ccf.find((e) => e.year === year)
    const s = site.find((e) => e.year === year)
    const cRounds = (c?.rounds ?? []).filter((r) => isDate(r.deadline) && !NOT_A_SUBMISSION.test(r.comment ?? '') && !OTHER_TRACK.test(r.comment ?? ''))
    const sRounds = (s?.rounds ?? []).filter((r) => isDate(r.deadline))
    if (s && sRounds.length) {
      // The same edition from two sources: its rounds are paired in date order, not by how near their dates lie.
      const fromSite = [...sRounds].sort(byDeadline), fromCcf = cRounds.filter((r) => !SIDE_TRACK.test(r.comment ?? '')).sort(byDeadline)
      const twin = new Map(alignDates(fromSite.map((r) => r.deadline), fromCcf.map((r) => r.deadline)).map(([i, j]) => [fromSite[i], fromCcf[j]]))
      const rounds: Collected['rounds'] = fromSite.map((r) => {
        const same = twin.get(r)
        return {
          ...r, abstract: r.abstract || (same?.deadline === r.deadline ? same.abstract : '') || '',
          // ccfddl's notification date for the round, unless it lies before the deadline the page states
          noti: r.noti || (same && same.noti > r.deadline ? same.noti : '') || '',
          sources: same?.deadline === r.deadline ? ['site', 'ccfddl'] : ['site'], evidence: s.evidence, tz: r.tz ?? (r.time ? '' : c?.timezone ?? ''),
        }
      })
      out.push({ year, link: s.url || c?.link || '', place: s.place || c?.place || '', event: s.event || eventStart(c?.date ?? ''), rounds })
    } else if (cRounds.length) {
      out.push({
        year,
        link: c!.link || s?.url || '',
        place: s?.place || c!.place,
        event: s?.event || eventStart(c!.date),
        rounds: cRounds.map((r) => ({ ...r, noti: r.noti || '', sources: ['ccfddl'], evidence: [], tz: c!.timezone ?? '' })),
      })
    }
  }
  return out
}

/** A collected round that is a side track by its comment ("optional abstract") rather than a round of the main track. */
const sideName = (a: Round): string => {
  const comment = (a.comment ?? '').trim()
  if (!SIDE_TRACK.test(comment)) return ''
  // Named by the first clause of the comment: "AAAI fast track; eligible …" reads "AAAI fast track".
  const short = comment.split(/[;:(]/)[0].trim() || comment
  return short.length > 22 ? short.slice(0, 21).trimEnd() + '…' : short
}
const KEEP_DAYS = 400 // a collected round that closed longer ago than this is not listed (it still counts as a round of its edition)
const AHEAD_YEARS = 3 // a conference with no news is projected this many years ahead at most

/** A row that is not stored yet and has no dates of its own: the form for a first deadline starts from it. */
export const blankRow = (conf: Conf, year: number, patch: Partial<Row> = {}): Row => ({
  id: uid(), confId: conf.id, conf, year, round: '', abstract: '', deadline: '', noti: '', event: '', location: '', url: '',
  status: 'estimated', checkedAt: '', checkedBy: '', source: 'manual', note: '', virtual: true, at: 0, exact: false,
  key: '', track: '', seq: 1, of: 1, ...patch,
})

/**
 * Stored deadlines + collected data + estimates → rows for display.
 *
 * Every row is a round with a name: the conference, the edition (year), the track, and which round of that
 * edition it is, counted in date order. Things are told to be the same round by that name and not by how near
 * their dates lie:
 *  - a stored deadline and a collected round of the same edition are the same round when they stand at the same
 *    place in date order (alignDates), so a date that moves stays with its row however far it moves;
 *  - next year's estimate is this year's round with the year one higher, and is replaced by the announced round
 *    of that name the day it is collected;
 *  - a paper follows the round it names (rowOfTarget).
 */
export function buildRows(confs: Conf[], deadlines: Deadline[], auto: AutoData | null, today: string): Row[] {
  const out: Row[] = []
  const stored = new Map<string, Row[]>()
  const confIds = new Set(confs.map((c) => c.id))
  for (const d of deadlines) {
    if (!confIds.has(d.confId)) continue
    stored.set(d.confId, [...(stored.get(d.confId) ?? []), { ...d, conf: null as unknown as Conf, virtual: false, at: 0, exact: false, key: '', track: '', seq: 1, of: 1 }])
  }
  const oldest = addDays(today, -KEEP_DAYS)

  for (const conf of confs) {
    const mine = (stored.get(conf.id) ?? []).map((r) => ({ ...r, conf }))
    const taken = new Set(mine.map((r) => r.id))
    const editions = auto ? collected(conf, auto) : []
    const listed: Row[] = [] // rows of this conference that go on the list
    /** Gives the rows of one edition and track their place: "2/3", and the name they are known by. */
    const number = (rows: Row[], year: number, track: string) => {
      rows.sort(byDeadline).forEach((r, i) => {
        Object.assign(r, { track, seq: i + 1, of: rows.length, key: `${conf.id}|${year}|${track}|${i + 1}` })
        // A person's own name for the round ("Research track") stays; a number is always counted afresh.
        if (!track && (!r.round || NUMBERED.test(r.round))) r.round = rows.length > 1 ? `${i + 1}/${rows.length}` : ''
        if (r.virtual) {
          // A row that is not stored yet is stored under this id when someone confirms it. It must not be the id
          // of a deadline already stored, or confirming it would overwrite that one.
          let id = `${conf.id}-${year}-${track ? track.replace(/[^\p{L}\p{N}]+/gu, '') + '-' : ''}${i + 1}`
          while (taken.has(id)) id += '+'
          r.id = id
        }
      })
    }
    const collectedRow = (ed: Collected, a: Collected['rounds'][number], round = ''): Row => ({
      id: '', confId: conf.id, conf, year: ed.year, round, abstract: a.abstract, deadline: a.deadline, noti: a.noti, event: ed.event, location: ed.place, url: ed.link,
      status: 'auto', checkedAt: auto!.generatedAt.slice(0, 10), checkedBy: '', source: a.sources[0], note: '', virtual: true, at: 0, exact: false,
      key: '', track: '', seq: 1, of: 1, autoNow: autoSigTimed(a), sources: a.sources, evidence: a.evidence, time: a.time, tz: a.tz,
    })
    /** A stored deadline and the collected round of the same name: what is shown, and whether the two disagree. */
    const merge = (row: Row, ed: Collected, a: Collected['rounds'][number]) => {
      const source = a.sources[0]
      row.autoNow = autoSigTimed(a)
      if (row.status !== 'verified') {
        // Not confirmed by anyone (an estimate from the sheet): the collected values are shown.
        Object.assign(row, {
          abstract: a.abstract, deadline: a.deadline, noti: a.noti || row.noti, notiEstimated: !a.noti && !!row.noti, status: 'auto',
          url: ed.link || row.url, location: ed.place || row.location, event: ed.event || row.event, source,
          checkedAt: auto!.generatedAt.slice(0, 10), checkedBy: '', sources: a.sources, evidence: a.evidence, time: a.time, tz: a.tz,
        })
        return
      }
      // A notification date that is missing or was saved as a guess gives way to the one a source announces.
      if ((row.notiEstimated || !row.noti) && a.noti) Object.assign(row, { noti: a.noti, notiEstimated: false })
      // All three dates are compared every day, but a date is only worth an alert while it is still ahead:
      // a deadline that has closed on both sides is left alone, and so is a notification that has passed.
      const dueOpen = row.deadline >= today || a.deadline >= today
      const notiOpen = row.noti >= today || a.noti >= today
      const shown = { ...a, deadline: dueOpen ? a.deadline : row.deadline, abstract: dueOpen ? a.abstract : row.abstract, noti: notiOpen ? a.noti : row.noti }
      const differs = row.deadline !== shown.deadline || (!!shown.abstract && row.abstract !== shown.abstract) || (!!shown.noti && row.noti !== shown.noti)
      // The closing time on its own: same day, both sides state a time, and the two moments differ ("AoE" and
      // "UTC-12" are the same moment and no change). Only while the deadline is still open.
      const theirs = closesAt(a.deadline, a.time, a.tz)
      const clock = dueOpen && row.deadline === a.deadline && !!row.time && theirs.exact && closesAt(row.deadline, row.time, row.tz).at !== theirs.at
      // What a person confirmed is remembered with the time, or without it (saved before times were compared).
      const seen = row.autoSig === autoSigTimed(a) || (!clock && row.autoSig === autoSig(a))
      if ((differs || clock) && !seen) row.autoDiff = { ...shown, sig: autoSigTimed(a), link: ed.link, source, clock }
      row.sources = a.sources
      row.evidence = a.evidence
      if (row.deadline === a.deadline && !row.time) Object.assign(row, { time: a.time, tz: a.tz })
    }
    /** A round of an edition that has not announced it, shown where the round it comes from stood `years` earlier. */
    const estimate = (from: Row, years: number, patch: Partial<Row> = {}): Row => {
      const shift = (d: string) => (d ? addYears(d, years) : '')
      return {
        ...from, id: '', year: from.year + years, abstract: shift(from.abstract), deadline: shift(from.deadline), noti: shift(from.noti), event: shift(from.event), location: '',
        status: 'estimated', notiEstimated: false, checkedAt: '', checkedBy: '', source: 'estimate', note: '', virtual: true, derivedFrom: from.deadline,
        autoDiff: undefined, autoNow: undefined, autoSig: undefined, sources: undefined, evidence: undefined, time: undefined, tz: undefined, added: undefined, ...patch,
      }
    }

    // 1) Tracks a member added by hand ("Poster"): their own rounds, never a collected one, never projected.
    const sideTracks = new Map<string, Row[]>()
    for (const r of mine.filter((x) => x.added)) {
      const k = `${r.year}|+${r.round.trim().toLowerCase()}`
      sideTracks.set(k, [...(sideTracks.get(k) ?? []), r])
    }
    for (const [k, rows] of sideTracks) {
      number(rows, Number(k.split('|')[0]), k.slice(k.indexOf('|') + 1))
      listed.push(...rows)
    }

    // 2) The main track, edition by edition: stored deadlines and collected rounds of the same edition, paired in date order.
    const main = mine.filter((r) => !r.added)
    const years = [...new Set([...main.map((r) => r.year), ...editions.map((e) => e.year)])].sort((a, b) => a - b)
    const shapes: { year: number; rounds: Row[] }[] = [] // every edition with the rounds it is known to have
    for (const year of years) {
      const mineHere = main.filter((r) => r.year === year).sort(byDeadline)
      const ed = editions.find((e) => e.year === year)
      const rounds: Row[] = [...mineHere]
      if (ed) {
        const theirs = [...ed.rounds].sort(byDeadline)
        // A side track the collector names ("optional abstract") is its own track; a stored row of that name is that track.
        for (const a of theirs.filter(sideName)) {
          const name = sideName(a), at = rounds.findIndex((r) => r.round === name)
          const row = at >= 0 ? rounds.splice(at, 1)[0] : collectedRow(ed, a, name)
          if (at >= 0) merge(row, ed, a)
          number([row], year, `+${name.toLowerCase()}`)
          if (!row.virtual || row.deadline > oldest) listed.push(row)
        }
        const mainRounds = theirs.filter((a) => !sideName(a))
        const pairs = alignDates(rounds.map((r) => r.deadline), mainRounds.map((a) => a.deadline))
        const rowOf = new Map(pairs.map(([i, j]) => [mainRounds[j], rounds[i]]))
        for (const a of mainRounds) {
          const row = rowOf.get(a)
          if (row) merge(row, ed, a)
          else rounds.push(collectedRow(ed, a))
        }
      }
      if (rounds.length) shapes.push({ year, rounds: rounds.sort(byDeadline) })
    }

    // 3) An edition that has announced fewer rounds than the one before it. Rounds are announced in order, so a
    // round of the earlier edition that would close after every round announced so far may simply not be out yet
    // (MobiCom 2027: summer round announced, winter round "TBD"): it is shown as an estimate until it is announced
    // or its day has passed. It is not shown when a round that is announced gives its results after that day: the
    // edition's one review then runs across it, and the round was folded into it (ICS 2027: one cycle where 2026
    // had two). A round that would close before an announced one was dropped.
    for (let k = 1; k < shapes.length; k++) {
      const now = shapes[k], before = shapes[k - 1], years = now.year - before.year
      if (now.rounds.length >= before.rounds.length) continue
      const was = before.rounds.map((r) => addYears(r.deadline, years))
      const last = Math.max(...alignDates(now.rounds.map((r) => r.deadline), was).map(([, j]) => j))
      const known = now.rounds[0]
      for (let j = last + 1; j < was.length; j++) {
        if (was[j] < today) continue
        if (now.rounds.some((r) => r.noti && !r.notiEstimated && r.noti >= was[j])) continue
        now.rounds.push(estimate(before.rounds[j], years, { url: known.url, location: known.location, event: known.event }))
      }
    }
    for (const s of shapes) {
      number(s.rounds, s.year, '')
      listed.push(...s.rounds.filter((r) => !r.virtual || r.status === 'estimated' || r.deadline > oldest))
    }

    // 4) Past the last edition anything is known of: each of its rounds that has closed is shown again a year on,
    // under the same number, until the next edition is announced. A conference that has gone a year with no news
    // is carried a further year, up to AHEAD_YEARS, rather than dropping off the list.
    const latest = shapes[shapes.length - 1]
    for (const r of latest?.rounds ?? []) {
      if (r.status === 'estimated' || r.deadline >= today) continue
      let years = 1
      while (years < AHEAD_YEARS && addYears(r.deadline, years) < today) years++
      if (addYears(r.deadline, years) < today) continue
      const est = estimate(r, years)
      Object.assign(est, { key: `${conf.id}|${est.year}||${r.seq}`, id: `${conf.id}-${est.year}-${r.seq}` })
      while (taken.has(est.id)) est.id += '+'
      listed.push(est)
    }
    out.push(...listed)
  }
  for (const r of out) Object.assign(r, closesAt(r.deadline, r.time, r.tz))
  return out.sort((a, b) => a.deadline.localeCompare(b.deadline) || a.conf.acronym.localeCompare(b.conf.acronym))
}

// ---------- owners ----------
/** Who takes a share of the conferences: the students. Professors, postdocs, undergraduates and alumni do not. */
export const ownsConfs = (m: Member) => m.role === 'MS' || m.role === 'PhD'
/**
 * Conferences shared out evenly among the MS and PhD students; returns only the ones whose owner changes.
 * Everyone keeps what they already have where the numbers allow, so adding one conference or one person
 * moves as few as possible. When the count does not divide, the extra ones go to MS students first, then PhD.
 * With no student on the list owners are picked by hand and stay as picked: only a name that is no longer on
 * the member list at all is taken off.
 */
export function shareOwners(confs: Conf[], members: Member[]): Conf[] {
  const people = members.filter(ownsConfs).sort((a, b) => (a.role === 'MS' ? 0 : 1) - (b.role === 'MS' ? 0 : 1) || a.name.localeCompare(b.name))
  if (!people.length) return confs.filter((c) => c.owner && !members.some((m) => m.name === c.owner)).map((c) => ({ ...c, owner: '' }))
  const base = Math.floor(confs.length / people.length), extra = confs.length % people.length
  const sorted = [...confs].sort((a, b) => a.acronym.localeCompare(b.acronym) || a.id.localeCompare(b.id))
  const room = new Map(people.map((p, i) => [p.name, base + (i < extra ? 1 : 0)]))
  const pool: Conf[] = []
  for (const c of sorted) {
    const left = room.get(c.owner)
    if (left) room.set(c.owner, left - 1) // stays where it is
    else pool.push(c) // no owner, an owner who takes no share, or one who already has a full share
  }
  const out: Conf[] = []
  for (const p of people) for (let n = room.get(p.name)!; n > 0 && pool.length; n--) out.push({ ...pool.shift()!, owner: p.name })
  return out
}

// ---------- backup files ----------
const STATUSES = ['verified', 'auto', 'estimated']
const PAPER_STATUSES = ['research', 'writing', 'submitted', 'accepted', 'rejected', 'idea', 'dropped'] // the last two are retired and still read

/**
 * A backup file, checked before any of it is stored: a file of another shape would otherwise be saved as it is
 * and break every page that reads it. Throws with the first thing that is wrong ("conferences, item 3: no acronym").
 * A list the file does not have counts as empty, an optional field that is missing gets its empty value, and
 * fields this version does not know are kept.
 */
export function readBackup(raw: unknown): Data {
  const bad = (what: string): never => { throw new Error(what) }
  const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
  if (!isObj(raw)) return bad('not a backup file')
  const COLLS: Coll[] = ['conferences', 'deadlines', 'papers', 'members', 'log']
  if (!COLLS.some((k) => Array.isArray(raw[k]))) bad('not a backup file')

  const items = <T,>(coll: Coll, read: (o: Record<string, unknown>, f: ReturnType<typeof fields>) => T): T[] => {
    const list = raw[coll] ?? []
    if (!Array.isArray(list)) return bad(`${coll} is not a list`)
    const ids = new Set<string>()
    return list.map((x, i) => {
      const where = `${coll}, item ${i + 1}`
      if (!isObj(x)) return bad(`${where}: not an item`)
      const f = fields(x, where)
      const id = f.need('id')
      if (ids.has(id)) bad(`${where}: the id "${id}" is used twice`)
      ids.add(id)
      return read(x, f)
    })
  }
  const fields = (o: Record<string, unknown>, where: string) => ({
    /** Text that has to be there. */
    need: (k: string) => (typeof o[k] === 'string' && (o[k] as string).trim() ? (o[k] as string) : bad(`${where}: no ${k}`)),
    /** Text that may be missing. */
    text: (k: string) => (o[k] == null ? '' : typeof o[k] === 'string' ? (o[k] as string) : bad(`${where}: ${k} is not text`)),
    /** A list of texts that may be missing. */
    texts: (k: string) => (o[k] == null ? [] : Array.isArray(o[k]) && (o[k] as unknown[]).every((v) => typeof v === 'string') ? (o[k] as string[]) : bad(`${where}: ${k} is not a list of names`)),
    oneOf: (k: string, allowed: string[]) => (allowed.includes(o[k] as string) ? (o[k] as string) : bad(`${where}: ${k} is "${String(o[k])}", not one of ${allowed.join(', ')}`)),
    where,
  })

  return {
    conferences: items('conferences', (o, f) => ({
      ...o, id: f.need('id'), acronym: f.need('acronym'), name: f.text('name'), area: f.text('area'), kiise: f.text('kiise'),
      bk: o.bk == null ? null : typeof o.bk === 'number' ? o.bk : bad(`${f.where}: bk is not a number`),
      blind: f.text('blind'), owner: f.text('owner'), ...(o.ccfddl == null ? {} : { ccfddl: f.text('ccfddl') }),
    })),
    deadlines: items('deadlines', (o, f) => ({
      ...o, id: f.need('id'), confId: f.need('confId'),
      year: typeof o.year === 'number' && Number.isFinite(o.year) ? o.year : bad(`${f.where}: year is not a number`),
      round: f.text('round'), abstract: f.text('abstract'),
      deadline: !f.text('deadline') || isDate(f.text('deadline')) ? f.text('deadline') : bad(`${f.where}: deadline "${f.text('deadline')}" is not a date`),
      noti: f.text('noti'), event: f.text('event'), location: f.text('location'), url: f.text('url'),
      status: f.oneOf('status', STATUSES) as Deadline['status'], checkedAt: f.text('checkedAt'), checkedBy: f.text('checkedBy'), source: f.text('source'), note: f.text('note'),
    })),
    papers: items('papers', (o, f) => {
      const t = o.target
      if (t != null && !isObj(t)) bad(`${f.where}: target is not an item`)
      const tf = isObj(t) ? fields(t, `${f.where}, target`) : null
      const history = o.history == null ? [] : Array.isArray(o.history) ? o.history : bad(`${f.where}: history is not a list`)
      return {
        ...o, id: f.need('id'), title: f.text('title'), group: f.text('group'), members: f.texts('members'), start: f.text('start'),
        status: f.oneOf('status', PAPER_STATUSES) as PaperStatus,
        target: tf ? ({ ...(t as object), confId: tf.text('confId'), label: tf.text('label'), deadline: tf.text('deadline'), noti: tf.text('noti') } as PaperTarget) : null,
        history: history.map((h, i) => {
          if (!isObj(h)) return bad(`${f.where}, history ${i + 1}: not an item`)
          const hf = fields(h, `${f.where}, history ${i + 1}`)
          return { ...h, label: hf.text('label'), deadline: hf.text('deadline'), result: hf.oneOf('result', ['accepted', 'rejected']) as 'accepted' | 'rejected', date: hf.text('date') }
        }),
        note: f.text('note'), link: f.text('link'), ...(o.links == null ? {} : { links: f.texts('links') }),
      }
    }),
    members: items('members', (o, f) => ({ ...o, id: f.need('id'), name: f.need('name'), role: (o.role == null ? '' : f.oneOf('role', ['', ...ROLES])) as Member['role'] })),
    log: items('log', (o, f) => ({ ...o, id: f.need('id'), at: f.text('at'), by: f.text('by'), text: f.text('text') })),
  }
}
