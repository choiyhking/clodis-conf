export interface Conf {
  id: string
  acronym: string
  name: string
  area: string
  kiise: string // KIISE (Korean Institute of Information Scientists and Engineers) rank: 'S' | 'A' | ''
  bk: number | null // BK21 recognised IF: 1–4
  blind: string
  owner: string // member who keeps this conference's dates correct
  ccfddl?: string // key in the ccfddl dataset, e.g. "DB/sigmod"
}

export type DeadlineStatus = 'verified' | 'auto' | 'estimated'

export interface Deadline {
  id: string
  confId: string
  year: number // conference edition
  round: string // "1/2", or "" for single-round conferences
  abstract: string
  deadline: string
  noti: string
  event: string
  location: string
  url: string
  status: DeadlineStatus
  notiEstimated?: boolean
  checkedAt: string
  checkedBy: string
  source: string
  note: string
  time?: string // closing time of day a person entered, e.g. "23:59". Empty: the collected one, else 23:59 AoE
  tz?: string // the zone that time is in, e.g. "AoE", "UTC", "PT"
  autoSig?: string // the collected value at the time a person confirmed; a later change raises "Changed"
  // A deadline of its own that a person added, for a track the site does not collect ("Poster", "Short Paper").
  // It is never taken for a collected round, however near in date, and is not projected to next year.
  added?: boolean
}

export interface Round {
  abstract: string
  deadline: string
  noti: string
  comment?: string
  time?: string // "23:59" — time of day of the deadline, when the source states it
  tz?: string // zone of that time when the round itself states one ("AoE", "UTC-5")
}

/** What the UI renders: stored deadlines merged with collected data and last-year estimates. */
export interface Row extends Deadline {
  conf: Conf
  virtual: boolean // not stored yet (collected or estimated)
  derivedFrom?: string // for estimates: last year's deadline this was projected from
  autoDiff?: Round & { link?: string; source: string; sig: string; clock?: boolean } // collected value disagrees with the confirmed one (clock: the closing time does)
  autoNow?: string // signature of the collected round this row stands for, whether or not it differs
  sources?: string[] // which collectors reported this deadline: 'ccfddl' | 'site'
  evidence?: string[] // lines of the conference page the dates were read from
  time?: string // deadline time of day, e.g. "23:59"
  tz?: string // timezone that time is in, e.g. "AoE" or "UTC-8"
  at: number // the exact moment submissions close, as a UTC timestamp (see closesAt)
  // The round's name. Rows are told apart, and papers find their round, by this and not by the date:
  key: string // conference | edition | track | number, e.g. "sigmod|2027||2"
  track: string // '' for the main track; "+poster" for a track of its own
  seq: number // which round of its edition and track this is, in date order, from 1
  of: number // how many rounds that edition and track has
  exact: boolean // false when the source gave no time of day and 23:59 AoE was assumed
}

export interface CcfEdition {
  year: number
  link: string
  place: string
  date: string
  timezone?: string
  rounds: Round[]
}
/** One edition as the site-reading agent read it off the conference's own site. */
export interface SiteEdition {
  year: number
  url: string
  rounds: Round[]
  evidence: string[]
  fetchedAt: string
  place: string // where the conference is held, '' when the page did not say
  event: string // its first day, '' when the page did not say
}
/** public/data/site-readings.json: what the scheduled site-reading agent read off conference sites. */
export interface SiteReadings {
  updatedAt: string
  confs: Record<string, { year: number; url: string; rounds: Round[]; evidence: string[]; checkedAt: string; place?: string; eventStart?: string; eventEnd?: string }[]>
}
export interface AutoData {
  generatedAt: string
  ccfddl: Record<string, { title: string; name?: string; editions: CcfEdition[] }> // name: the full name as ccfddl gives it
  site?: Record<string, SiteEdition[]> // not in ccfddl.json: filled in from site-readings.json when both are loaded
}

// research: being worked on, no venue chosen yet → writing: aimed at a deadline → submitted → accepted / rejected
export type PaperStatus = 'research' | 'writing' | 'submitted' | 'accepted' | 'rejected'

export interface PaperTarget {
  confId: string // '' for a venue that is not tracked here (a journal, a domestic conference): its name and dates are typed in
  label: string // "SIGMOD R2/4"
  deadline: string
  noti: string
  // The round by name (see Row). Absent for a venue that is not tracked, and on a target saved before rounds had names.
  year?: number
  track?: string
  seq?: number
  of?: number // how many rounds the edition had when this was saved: if that has changed, the number no longer says which round
}
export interface PaperHistory {
  label: string
  deadline: string
  result: 'accepted' | 'rejected'
  date: string
}
export interface Paper {
  id: string
  title: string
  group: string // research topic
  members: string[]
  start: string
  status: PaperStatus
  target: PaperTarget | null
  history: PaperHistory[]
  note: string
  link: string // legacy single link; new data uses `links`
  links?: string[]
  after?: { label: string; date: string }[] // dates to keep once accepted: camera-ready and anything else the authors add
  // While under review, what is true of this paper only (the conference's own dates are not touched):
  resultDue?: string // when its result is expected, if not on the conference's notification date (a revision's final decision)
  revision?: boolean // the reviewers asked for a revision; still under review, shown with its own mark
  revisionDue?: string // when the revised paper is due
  revisionOn?: string // the day it was marked as in revision: where the revision starts when the notification date does not say
}

export const ROLES = ['Professor', 'Postdoc', 'PhD', 'MS', 'Undergrad', 'Alumni'] as const
export type Role = (typeof ROLES)[number] | ''

export interface Member {
  id: string
  name: string
  role: Role
}

/** One line of the activity log: who changed what, and when. */
export interface LogEntry {
  id: string
  at: string // ISO timestamp
  by: string
  text: string
}

export interface Data {
  conferences: Conf[]
  deadlines: Deadline[]
  papers: Paper[]
  members: Member[]
  log: LogEntry[]
}
export type Coll = keyof Data
