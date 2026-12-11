import { ROLES, type AutoData, type Coll, type Conf, type Data, type Deadline, type Member, type Paper, type PaperStatus, type Round, type Row, SiteReadings } from './types'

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

/**
 * Whether a paper's target is this row. A target is kept as a conference and a date; where a side track a member
 * added closes on the same day as the main track, the name tells the two apart. A name that fits neither (a round
 * renumbered since) counts for both rather than for none.
 */
export const aimsAt = (t: { confId: string; deadline: string; label: string } | null | undefined, r: Row, rows: Row[]): boolean =>
  !!t && t.confId === r.confId && t.deadline === r.deadline &&
  (rowLabel(r) === t.label || !rows.some((o) => o !== r && o.confId === r.confId && o.deadline === r.deadline && rowLabel(o) === t.label))
/** The row a target stands for, if it is among the rows. */
export const rowOfTarget = (t: { confId: string; deadline: string; label: string } | null | undefined, rows: Row[]) =>
  t ? rows.find((r) => aimsAt(t, r, rows)) : undefined

/**
 * Time left to the deadline a paper is aimed at, counted as the Deadlines table counts it: to the moment its row
 * closes. A date alone would call an AoE deadline closed through most of its last day in Korea. A target that has
 * no row (a venue that is not tracked) closes at 23:59 AoE of its date.
 */
export const targetLeft = (t: { confId: string; deadline: string; label: string }, rows: Row[], now: number) =>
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
export const roleRank = (role: string) => {
  const i = ROLES.indexOf(role as (typeof ROLES)[number])
  return i < 0 ? ROLES.length : i
}
export const sortMembers = (ms: Member[]) => [...ms].sort((a, b) => roleRank(a.role) - roleRank(b.role) || a.name.localeCompare(b.name))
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
const TARGET_WINDOW = 45 // days: how far a deadline may move and still be the one a paper was aimed at
const LONE_WINDOW = 180 // days: the same, when only one row of that name lies that near (the same round of the same edition)
/**
 * A paper remembers its target as a conference plus a deadline date. When that date moves (an extension, a
 * corrected date, an estimate replaced by the real one) the paper follows it instead of losing its target.
 */
export function syncTargets(papers: Paper[], rows: Row[]): Paper[] {
  let touched = false
  const out = papers.map((p) => {
    const t = p.target
    if (!t || (p.status !== 'writing' && p.status !== 'submitted')) return p
    const mine = rows.filter((r) => r.confId === t.confId)
    let r = mine.find((x) => x.deadline === t.deadline)
    if (!r) {
      const named = mine.filter((x) => rowLabel(x) === t.label)
      const near = (list: Row[], window: number) => list
        .map((x) => [Math.abs(diffDays(x.deadline, t.deadline)), x] as const)
        .filter(([gap]) => gap <= window)
        .sort((a, b) => a[0] - b[0])
      r = near(named.length ? named : mine, TARGET_WINDOW)[0]?.[1]
      // An estimate can be further off than that (a conference that moves from spring to summer). The paper still
      // follows when exactly one row of the same name lies within half a year: last year's and next year's round of
      // that name are a year apart, so that one is the round the paper was aimed at.
      if (!r) {
        const far = near(named, LONE_WINDOW)
        if (far.length === 1) r = far[0][1]
      }
    }
    if (!r || (r.deadline === t.deadline && r.noti === t.noti)) return p
    touched = true
    return { ...p, target: { ...t, label: rowLabel(r), deadline: r.deadline, noti: r.noti } }
  })
  return touched ? out : papers
}
const MATCH_WINDOW = 21 // days: a collected round and a stored row this close are the same round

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
      const near = (d: string, list: Round[]) => list
        .map((x) => [Math.abs(diffDays(x.deadline, d)), x] as const)
        .filter(([gap]) => gap <= MATCH_WINDOW)
        .sort((a, b) => a[0] - b[0])[0]?.[1]
      const rounds: Collected['rounds'] = sRounds.map((r) => {
        const same = near(r.deadline, cRounds)
        return {
          ...r, abstract: r.abstract || (same?.deadline === r.deadline ? same.abstract : '') || '', noti: r.noti || same?.noti || '',
          sources: same?.deadline === r.deadline ? ['site', 'ccfddl'] : ['site'], evidence: s.evidence, tz: r.tz ?? (r.time ? '' : c?.timezone ?? ''),
        }
      })
      // Place and conference dates: what the page said, else what ccfddl has.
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

/** Round label for the i-th collected entry: side tracks keep their own name and don't count as rounds. */
function roundOf(rounds: Round[], i: number): string {
  const comment = (rounds[i].comment ?? '').trim()
  // A side track is named by the first clause of its comment: "AAAI fast track; eligible …" reads "AAAI fast track".
  if (SIDE_TRACK.test(comment)) {
    const short = comment.split(/[;:(]/)[0].trim() || comment
    return short.length > 22 ? short.slice(0, 21).trimEnd() + '…' : short
  }
  const main = rounds.filter((r) => !SIDE_TRACK.test(r.comment ?? ''))
  return main.length > 1 ? `${main.indexOf(rounds[i]) + 1}/${main.length}` : ''
}

/** Stored deadlines + collected data + last-year estimates → rows for display. */
export function buildRows(confs: Conf[], deadlines: Deadline[], auto: AutoData | null, today: string): Row[] {
  const confById = new Map(confs.map((c) => [c.id, c]))
  const rows: Row[] = []
  for (const d of deadlines) {
    const conf = confById.get(d.confId)
    if (conf) rows.push({ ...d, conf, virtual: false, at: 0, exact: false })
  }

  // 1) collected values
  if (auto) {
    for (const conf of confs) {
      // A deadline a person added for a side track is no collected round, however near its date lies to one
      const mine = rows.filter((r) => r.confId === conf.id && !r.added)
      const editions = collected(conf, auto)
      // A row stands for one collected round, and a round for one row: the nearest pairs are joined first. Left to
      // pick on its own, each round took the nearest row within the window, and two rounds three weeks apart
      // (VLDB closes every month) could both take the same row, one of them vanishing from the list.
      const pairs: { a: Round; r: Row; gap: number }[] = []
      for (const ed of editions) for (const a of ed.rounds) for (const r of mine) {
        const gap = Math.abs(diffDays(r.deadline, a.deadline))
        if (gap <= MATCH_WINDOW) pairs.push({ a, r, gap })
      }
      const rowOf = new Map<Round, Row>(), taken = new Set<Row>()
      for (const p of pairs.sort((x, y) => x.gap - y.gap)) {
        if (rowOf.has(p.a) || taken.has(p.r)) continue
        rowOf.set(p.a, p.r)
        taken.add(p.r)
      }
      // A conference whose last known round closed long ago would get no row at all, and with no row there is
      // nothing to project next year's dates from: its latest edition is kept however old it is.
      const fresh = (a: Round) => diffDays(a.deadline, today) > -400
      const keepLast = !mine.length && !editions.some((ed) => ed.rounds.some(fresh)) ? editions[editions.length - 1] : undefined
      for (const ed of editions) {
        ed.rounds.forEach((a, i) => {
          const round = roundOf(ed.rounds, i)
          // A saved row keeps its own label when it names a track ("Short Paper"), or when the collected data
          // has no label to give. A saved number ("1/2") gives way to the collected one: rounds are counted
          // from the collected dates, and a number saved earlier goes stale when a round is announced later.
          const keepsRound = (r: Row) => !!r.round && !(/^\d+\/\d+$/.test(r.round) && round)
          const source = a.sources[0]
          const best = rowOf.get(a)
          if (best) best.autoNow = autoSigTimed(a)
          if (best && best.status === 'verified') {
            // A notification date that is missing or was saved as a guess gives way to the one a source announces.
            if ((best.notiEstimated || !best.noti) && a.noti) Object.assign(best, { noti: a.noti, notiEstimated: false })
            // All three dates are compared every day, but a date is only worth an alert while it is still ahead:
            // a deadline that has closed on both sides is left alone, and so is a notification that has passed.
            const dueOpen = best.deadline >= today || a.deadline >= today
            const notiOpen = best.noti >= today || a.noti >= today
            const shown = { ...a, deadline: dueOpen ? a.deadline : best.deadline, abstract: dueOpen ? a.abstract : best.abstract, noti: notiOpen ? a.noti : best.noti }
            const differs = best.deadline !== shown.deadline || (!!shown.abstract && best.abstract !== shown.abstract) || (!!shown.noti && best.noti !== shown.noti)
            // The closing time on its own: same day, both sides state a time, and the two moments differ ("AoE" and
            // "UTC-12" are the same moment and no change). Only while the deadline is still open.
            const theirs = closesAt(a.deadline, a.time, a.tz)
            const clock = dueOpen && best.deadline === a.deadline && !!best.time && theirs.exact && closesAt(best.deadline, best.time, best.tz).at !== theirs.at
            // What a person confirmed is remembered with the time (new) or without it (saved before times were compared).
            const seen = best.autoSig === autoSigTimed(a) || (!clock && best.autoSig === autoSig(a))
            if ((differs || clock) && !seen) best.autoDiff = { ...shown, sig: autoSigTimed(a), link: ed.link, source, clock }
            best.sources = a.sources
            best.evidence = a.evidence
            if (!keepsRound(best)) best.round = round
            if (best.deadline === a.deadline && !best.time) Object.assign(best, { time: a.time, tz: a.tz })
          } else if (best) {
            // An estimate from the sheet, and the real dates are now out: show the collected values.
            Object.assign(best, {
              abstract: a.abstract,
              deadline: a.deadline,
              noti: a.noti || best.noti,
              notiEstimated: !a.noti && !!best.noti,
              status: 'auto',
              year: ed.year,
              round: keepsRound(best) ? best.round : round,
              url: ed.link || best.url,
              location: ed.place || best.location,
              event: ed.event || best.event,
              source,
              checkedAt: auto.generatedAt.slice(0, 10),
              checkedBy: '',
              sources: a.sources,
              evidence: a.evidence,
              time: a.time,
              tz: a.tz,
            })
          } else if (fresh(a) || ed === keepLast) {
            const row: Row = {
              id: `${conf.id}-${a.deadline}`,
              confId: conf.id,
              conf,
              year: ed.year,
              round,
              abstract: a.abstract,
              deadline: a.deadline,
              noti: a.noti,
              event: ed.event,
              location: ed.place,
              url: ed.link,
              status: 'auto',
              checkedAt: auto.generatedAt.slice(0, 10),
              checkedBy: '',
              source,
              note: '',
              virtual: true,
              at: 0,
              exact: false,
              autoNow: autoSigTimed(a),
              sources: a.sources,
              evidence: a.evidence,
              time: a.time,
              tz: a.tz,
            }
            rows.push(row)
          }
        })
      }
    }
  }

  // 2) no dates for the next edition yet → show last year's dates one year on (same calendar date)
  const byConf = new Map<string, Row[]>()
  // (added side-track deadlines stay out of this: they are neither projected nor counted as a round)
  for (const r of rows) if (!r.added) byConf.set(r.confId, [...(byConf.get(r.confId) ?? []), r])
  for (const list of byConf.values()) {
    for (const r of [...list]) {
      if (r.deadline >= today || r.status === 'estimated') continue
      // A row a year on stands for this round only if no other round of the conference lies nearer to it:
      // VLDB closes on the 1st of every month, and next March is the successor of this March, not of this April.
      // An announced round of the very edition the estimate would join is taken at its word, though: ICS 2027
      // announced one round where ICS 2026 had two, and no second round is guessed next to it.
      const another = (o: Row, years: number) => {
        if (o.status !== 'estimated' && o.year === r.year + years) return false
        const off = (x: Row) => Math.abs(diffDays(o.deadline, addYears(x.deadline, years)))
        return list.some((x) => x !== r && x !== o && x.status !== 'estimated' && off(x) < off(r))
      }
      const hasNext = list.some((o) => {
        const gap = diffDays(o.deadline, r.deadline)
        return gap > 300 && gap < 430 && !another(o, 1)
      })
      if (hasNext) continue
      // Usually one year ahead; if a conference has gone more than a year with no news, keep projecting
      // (up to three years) rather than letting it drop off the list.
      let years = 1
      while (years < 3 && addYears(r.deadline, years) < today) years++
      const shift = (d: string) => (d ? addYears(d, years) : '')
      const dl = shift(r.deadline)
      if (dl < today) continue
      // The edition this would join already has as many announced rounds as the one it is projected from had
      // ("2/2" → two; no number → one): it is fully announced, and a date that moved (ECAI: January in 2026,
      // held with IJCAI; April in 2027) is not guessed a second time. The count comes from the round label,
      // since earlier rounds of a past edition may no longer be among the rows.
      const had = Number(/^\d+\/(\d+)$/.exec(r.round)?.[1] ?? 1)
      if (list.filter((o) => o.status !== 'estimated' && o.year === r.year + years).length >= had) continue
      if (list.some((o) => Math.abs(diffDays(o.deadline, dl)) < 60 && !another(o, years))) continue // this round, real or projected, is already there
      const est: Row = {
        ...r,
        id: `${r.confId}-${dl}`,
        year: r.year + years,
        abstract: shift(r.abstract),
        deadline: dl,
        noti: shift(r.noti),
        event: shift(r.event),
        location: '',
        status: 'estimated',
        notiEstimated: false,
        checkedAt: '',
        checkedBy: '',
        source: 'estimate',
        note: '',
        virtual: true,
        derivedFrom: r.deadline,
        autoDiff: undefined,
        autoNow: undefined,
        autoSig: undefined,
        sources: undefined,
        evidence: undefined,
        time: undefined,
        tz: undefined,
      }
      rows.push(est)
      list.push(est)
    }
  }
  // 3) an edition whose later rounds are still estimates: its announced rounds are numbered with them.
  // MobiCom 2027 has its summer round out and its winter round projected from last year as "2/2";
  // the summer round then reads "1/2" and not as the edition's only round.
  const numbered = (x: string) => /^(\d+)\/(\d+)$/.exec(x)
  for (const list of byConf.values()) {
    const years = [...new Set(list.map((r) => r.year))].sort((a, b) => a - b)
    for (const year of years) {
      // Side tracks carry their own name and are not counted.
      const main = list.filter((r) => r.year === year && (!r.round || numbered(r.round))).sort((a, b) => a.deadline.localeCompare(b.deadline))
      const est = main.find((r) => r.status === 'estimated' && numbered(r.round))
      const n = est ? Number(numbered(est.round)![2]) : 0
      // Only when the rows are exactly the rounds the estimate speaks of, and no label already there says otherwise.
      if (n > 1 && main.length === n && main.every((r, i) => !r.round || r.round === `${i + 1}/${n}`)) {
        main.forEach((r, i) => (r.round = `${i + 1}/${n}`))
      }
      // An estimate reads like the round it was projected from.
      for (const r of list) {
        if (r.year !== year || r.status !== 'estimated' || r.round) continue
        const from = list.find((o) => o.deadline === r.derivedFrom && o.status !== 'estimated')
        if (from?.round) r.round = from.round
      }
    }
  }
  for (const r of rows) Object.assign(r, closesAt(r.deadline, r.time, r.tz))
  return rows.sort((a, b) => a.deadline.localeCompare(b.deadline) || a.conf.acronym.localeCompare(b.conf.acronym))
}

/**
 * Stored deadlines that no longer serve a purpose: closed more than a year ago AND superseded by a newer
 * stored deadline of the same conference. The most recent closed edition is always kept, because next
 * year's estimate is projected from it.
 */
export function obsoleteDeadlines(deadlines: Deadline[], today: string): Deadline[] {
  const cutoff = addYears(today, -1)
  // "Newer edition" means of the same track: a poster deadline a member added says nothing about the main track,
  // whose old deadline is what next year's estimate is made from.
  const track = (d: Deadline) => (d.added ? d.round.trim().toLowerCase() : '')
  return deadlines.filter((d) => d.deadline < cutoff && deadlines.some((o) => o.confId === d.confId && track(o) === track(d) && diffDays(o.deadline, d.deadline) > 300))
}

// ---------- owners ----------
/** Who takes a share of the conferences: the students. Professors, postdocs, undergraduates and alumni do not. */
export const ownsConfs = (m: Member) => m.role === 'MS' || m.role === 'PhD'
/**
 * Conferences shared out evenly among the MS and PhD students; returns only the ones whose owner changes.
 * Everyone keeps what they already have where the numbers allow, so adding one conference or one person
 * moves as few as possible. When the count does not divide, the extra ones go to MS students first, then PhD.
 * With no student on the list nothing is touched.
 */
export function shareOwners(confs: Conf[], members: Member[]): Conf[] {
  const people = members.filter(ownsConfs).sort((a, b) => (a.role === 'MS' ? 0 : 1) - (b.role === 'MS' ? 0 : 1) || a.name.localeCompare(b.name))
  if (!people.length || !confs.length) return []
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
