import { addDays, autoSig, rowLabel, targetOf } from './logic'
import type { Deadline, Member, Paper, PaperHistory, PaperTarget, Role, Row } from './types'

export const DEMO_PREFIX = 'demo-'
export const isDemo = (x: { id: string }) => x.id.startsWith(DEMO_PREFIX)

export interface DemoData {
  members: Member[]
  papers: Paper[]
  deadlines: Deadline[]
}

/**
 * Sample data that exercises every feature:
 *  - members in every role, and one whose role is not set (the students take a share of the conferences as owners),
 *  - papers in every status: no venue yet, due this week, two papers on one deadline, an estimated date,
 *    a venue that is not tracked (a journal, a domestic conference), under review (one of them in a numbered
 *    round), in revision with its own dates, a result due within days, accepted with dates still ahead,
 *    rejected once and three times,
 *  - deadlines a person saved, in every state: checked yesterday, checked long ago, a deadline the collector
 *    has since moved (Changed), a notification it has moved, a difference the person already looked at,
 *    a closing time typed in, a notification date that is a guess, and dates entered before any collector
 *    had them.
 * Each saved deadline says in its note what it is there to show.
 *
 * Everything is built from the real deadlines so the dates line up across pages, and every id starts
 * with "demo-" so it can all be removed again without touching real data.
 */
export function demoData(rows: Row[], members: Member[], today: string): DemoData {
  const extra: Member[] = [
    { id: `${DEMO_PREFIX}m1`, name: '김하늘', role: 'Postdoc' },
    { id: `${DEMO_PREFIX}m2`, name: '이서준', role: 'PhD' },
    { id: `${DEMO_PREFIX}m5`, name: '윤채원', role: 'PhD' },
    { id: `${DEMO_PREFIX}m3`, name: '정다은', role: 'MS' },
    { id: `${DEMO_PREFIX}m6`, name: '오민재', role: 'MS' },
    { id: `${DEMO_PREFIX}m4`, name: '한지호', role: 'Undergrad' },
    { id: `${DEMO_PREFIX}m7`, name: '송유진', role: 'Alumni' },
    { id: `${DEMO_PREFIX}m8`, name: '강도윤', role: '' }, // role not set: listed apart on the Lab page
  ].filter((m) => !members.some((x) => x.name === m.name)) as Member[]
  const all = [...members, ...extra]

  // ---------- papers ----------
  const target = targetOf
  const used = new Set<string>()
  const pick = (ok: (r: Row) => boolean, prefer: string[] = []) => {
    const pool = rows.filter((r) => ok(r) && !used.has(r.confId))
    const r = prefer.map((id) => pool.find((x) => x.confId === id)).find(Boolean) ?? pool[0]
    if (r) used.add(r.confId)
    return r
  }
  const upcoming = (min: number, max: number) => (r: Row) => r.deadline >= addDays(today, min) && r.deadline <= addDays(today, max)
  const inReview = (r: Row) => r.deadline < today && !!r.noti && r.noti > today
  const decided = (r: Row) => !!r.noti && r.noti < today && r.noti > addDays(today, -200)
  /** A decided deadline whose result arrived comfortably before `next` was due: a believable earlier attempt. */
  const before = (next: Row | undefined) => {
    if (!next) return undefined
    const r = rows
      .filter((x) => !used.has(x.confId) && !!x.noti && x.noti < today && x.noti < addDays(next.deadline, -20) && x.deadline > addDays(next.deadline, -400))
      .sort((a, b) => b.noti.localeCompare(a.noti))[0]
    if (r) used.add(r.confId)
    return r
  }
  const past = (r: Row | undefined, result: 'accepted' | 'rejected'): PaperHistory[] =>
    r ? [{ label: rowLabel(r), deadline: r.deadline, result, date: r.noti || r.deadline }] : []

  const prof = all.find((m) => m.role === 'Professor')?.name
  const people = all.filter((m) => m.role && m.role !== 'Professor' && m.role !== 'Alumni').map((m) => m.name)
  const gone = all.find((m) => m.role === 'Alumni')?.name
  const who = (...idx: number[]) => [...new Set(idx.map((i) => people[i % Math.max(1, people.length)]))].filter(Boolean)
  const withProf = (names: string[]) => (prof ? [...names, prof] : names)
  const link = (kind: string, slug: string) => `https://example.com/${kind}/${slug}`

  const week = pick(upcoming(1, 9)) // due within days: the D-day counts turn urgent
  const soon = pick(upcoming(10, 30), ['mobisys', 'osdi', 'dsn'])
  const month = pick(upcoming(30, 75), ['ndss', 'sigmod', 'nsdi'])
  const quarter = pick(upcoming(75, 150), ['sosp', 'eurosys', 'atc'])
  const far = pick((r) => upcoming(150, 300)(r) && r.status === 'estimated', ['ccs', 'usenix-security', 'socc'])
  // The review that ends first: a result due within days
  const due = [...rows].filter(inReview).sort((a, b) => a.noti.localeCompare(b.noti))[0]
  if (due) used.add(due.confId)
  // One of the papers under review sits in a numbered round ("R1/2") where the data has one
  const rev1 = pick((r) => inReview(r) && /^\d+\/\d+$/.test(r.round)) ?? pick(inReview, ['eurosys', 'conext', 'asplos'])
  const rev2 = pick(inReview, ['fast', 'nsdi', 'www'])
  const rev3 = pick(inReview, ['sigmetrics', 'icde', 'infocom'])
  const rev4 = pick(inReview, ['vldb', 'mobicom', 'sensys'])
  // Under review where the notification date is only a guess (saved as one below, with the other sample deadlines)
  // …a closed deadline whose notification date the site never gave: the collector has none to put in its place
  const rev5 = pick((r) => r.deadline < today && r.deadline > addDays(today, -330) && !r.noti)
  const rev5Noti = addDays(today, 41)
  // The acceptance that came in last, with the conference itself still ahead: its camera-ready is not due yet
  const fresh = [...rows].filter((r) => decided(r) && (!r.event || r.event > addDays(today, 40))).sort((a, b) => b.noti.localeCompare(a.noti))[0]
  const won1 = (fresh && pick((r) => r === fresh)) ?? pick(decided, ['socc', 'ccs', 'imc'])
  const won2 = pick(decided, ['icdcs', 'middleware', 'cluster'])
  const lost1 = pick(decided, ['usenix-security', 'ndss', 'sensys'])
  const lost2 = pick(decided, ['sc', 'hpdc', 'icpp'])
  const lost3 = pick(decided)
  const pulled = pick(decided)
  /** A venue this site does not track: its name and dates are typed in by the authors. */
  const other = (label: string, deadline: string, noti = ''): PaperTarget => ({ confId: '', label, deadline, noti })
  const auditTry2 = before(month) // Namespace escape audit: second rejection
  const auditTry1 = before(auditTry2) // …and the first
  const crawlTry = before(rev2)
  const driftTry = before(won2)
  // Flaky test root causes: each try sent only after the one before came back, so the attempts never overlap
  const flakyTry2 = before(lost3)
  const flakyTry1 = before(flakyTry2)
  const rolloutTry = before(rev4) // Firmware update rollouts: rejected once, now in revision elsewhere

  type Draft = Omit<Paper, 'id' | 'link' | 'note' | 'links'> & { note?: string; links?: string[] }
  const drafts: Draft[] = [
    // Researching: no venue yet
    { title: 'LogNER', group: 'Log analysis', members: who(2), start: addDays(today, -25), status: 'research', target: null, history: [],
      note: 'Named-entity recognition on raw system logs. Deciding between a systems venue and an NLP one.', links: [link('overleaf', 'logner')] },
    { title: 'Edge cache placement', group: 'IoT & edge', members: who(4, 6), start: addDays(today, -12), status: 'research', target: null, history: [] },
    { title: 'Cgroup accounting drift', group: 'Resource monitoring', members: withProf(who(5)), start: addDays(today, -60), status: 'research', target: null, history: [],
      note: 'Measurement study. Needs two more clusters before it is a paper.' },
    // Back to researching after a rejection: the earlier attempt stays in the log
    { title: 'Syscall graph embeddings', group: 'Container security', members: who(3), start: addDays(today, -300), status: 'research', target: null,
      history: past(pulled, 'rejected'),
      note: 'Rejected over a bug in the evaluation. Redoing the experiments before choosing a venue.' },

    { title: 'Trace sampling for eBPF', group: 'Resource monitoring', members: who(0, 5), start: addDays(today, -240), status: 'research', target: null,
      history: [],
      note: 'Early measurements only. No venue chosen yet.' },

    // In progress: aimed at a deadline
    { title: 'Kernel patch triage', group: 'Container security', members: withProf(who(1, 4)), start: addDays(today, -110), status: 'writing', target: week ? target(week) : null, history: [],
      note: 'Due this week. Abstract is in; figures 4 and 6 still to redo.', links: [link('overleaf', 'patch-triage')] },
    { title: 'LLM-seccomp', group: 'Container security', members: withProf(who(0)), start: addDays(today, -95), status: 'writing', target: soon ? target(soon) : null, history: [],
      note: 'Evaluation still missing the Firecracker baseline.', links: [link('overleaf', 'llm-seccomp'), link('github', 'llm-seccomp'), link('slides', 'llm-seccomp-labmeeting')] },
    // A second paper on the same deadline: two chips in one row of the Deadlines page
    { title: 'Seccomp profile mining', group: 'Container security', members: who(5, 2), start: addDays(today, -70), status: 'writing', target: soon ? target(soon) : null, history: [] },
    { title: 'Namespace escape audit', group: 'Container security', members: who(1, 3), start: addDays(today, -520), status: 'writing', target: month ? target(month) : null,
      history: [...past(auditTry1, 'rejected'), ...past(auditTry2, 'rejected')], note: 'Third attempt. Reviewers asked for a larger corpus both times.', links: [link('overleaf', 'ns-audit')] },
    { title: 'eBPF database tracing', group: 'Resource monitoring', members: who(2, 0), start: addDays(today, -40), status: 'writing', target: quarter ? target(quarter) : null, history: [] },
    { title: 'Anomaly triage with small LMs', group: 'Log analysis', members: who(4), start: addDays(today, -15), status: 'writing', target: far ? target(far) : null, history: [],
      note: 'Target date is still an estimate from last year.' },
    // Aimed at a venue that is not tracked here
    { title: 'Container image provenance', group: 'Container security', members: who(6, 1), start: addDays(today, -80), status: 'writing', target: other('KCC 2027', addDays(today, 45)), history: [],
      note: 'Domestic conference first, then an extended version.' },

    // Still being written after its deadline went by: "deadline passed"
    { title: 'Checkpoint compression for VMs', group: 'Resource monitoring', members: who(6, 1), start: addDays(today, -85), status: 'writing',
      target: other('IEEE Access', addDays(today, -5)), history: [], note: 'Sample: the deadline went by five days ago and the paper is still marked as being written.' },

    // Being written for a venue with no deadline yet (a journal): "submission TBD"
    { title: 'Tracing overhead in microservices', group: 'Resource monitoring', members: who(2, 4), start: addDays(today, -50), status: 'writing',
      target: other('IEEE TSC', ''), history: [], note: 'Sample: a journal, with no deadline to write towards.' },
    // Sent to a journal that gives no result date: "noti TBD"
    { title: 'Container image deduplication', group: 'Container security', members: who(5, 0), start: addDays(today, -160), status: 'submitted',
      target: other('ACM TOS', addDays(today, -45)), history: [], note: 'Sample: under review with no result date given.' },

    // Under review
    { title: 'Tail latency of serverless chains', group: 'Resource monitoring', members: withProf(who(4, 0)), start: addDays(today, -200), status: 'submitted', target: due ? target(due) : null, history: [],
      note: 'Notification expected within days.' },
    { title: 'MicroVM for IoT gateways', group: 'IoT & edge', members: withProf(who(1)), start: addDays(today, -230), status: 'submitted', target: rev1 ? target(rev1) : null, history: [], links: [link('overleaf', 'microvm')] },
    { title: 'Web crawling at the edge', group: 'IoT & edge', members: who(0, 6), start: addDays(today, -420), status: 'submitted', target: rev2 ? target(rev2) : null, history: past(crawlTry, 'rejected') },
    // In revision: its own dates, the conference's are not touched
    { title: 'Burst-aware autoscaling', group: 'Resource monitoring', members: who(3, 5), start: addDays(today, -140), status: 'submitted', target: rev3 ? target(rev3) : null, history: [],
      revision: true, revisionOn: addDays(today, -18), revisionDue: addDays(today, 24), resultDue: addDays(today, 66), note: 'Major revision: one more workload and a cost model.' },
    // In revision after an earlier rejection: the earlier attempt shows as a Previous submission before it
    { title: 'Firmware update rollouts', group: 'IoT & edge', members: who(6, 2), start: addDays(today, -320), status: 'submitted',
      target: rev4 ? target(rev4) : other('IEEE TMC', addDays(today, -100), addDays(today, 80)), history: past(rolloutTry, 'rejected'),
      revision: true, revisionOn: addDays(today, -9), revisionDue: addDays(today, 31), resultDue: addDays(today, 80),
      note: 'Rejected once, then a major revision here: add the staged-rollout experiment.' },
    // A journal: submitted, with the result date the authors typed
    { title: 'Survey of container escape defences', group: 'Container security', members: withProf(who(2, 3)), start: addDays(today, -330), status: 'submitted',
      target: other('IEEE TDSC', addDays(today, -75), addDays(today, 50)), history: [], links: [link('overleaf', 'escape-survey')] },

    // Under review, the notification date a guess: the time left carries a "?"
    { title: 'Kernel lockdown policies', group: 'Container security', members: who(1, 5), start: addDays(today, -190), status: 'submitted', target: rev5 ? target({ ...rev5, noti: rev5Noti }) : null, history: [],
      note: 'Sample: the notification date has not been announced; the one shown is a guess.' },
    // The result is expected today
    { title: 'Page cache thrashing in containers', group: 'Resource monitoring', members: who(3, 1), start: addDays(today, -210), status: 'submitted',
      target: other('IEEE TC', addDays(today, -95), today), history: [], note: 'Sample: the result is expected today.' },
    // The result day has gone by and nobody has entered the result: "noti due"
    { title: 'Cold-start prediction for functions', group: 'Resource monitoring', members: who(0, 3), start: addDays(today, -260), status: 'submitted',
      target: other('IEEE TPDS', addDays(today, -130), addDays(today, -6)), history: [], note: 'Sample: the result was expected six days ago and has not been entered.' },
    // A revision already handed in: what is left is the wait for the final result
    { title: 'Syscall filtering at scale', group: 'Container security', members: who(4, 6), start: addDays(today, -300), status: 'submitted',
      target: other('ACM TOCS', addDays(today, -170), addDays(today, -50)), history: [],
      revision: true, revisionOn: addDays(today, -50), revisionDue: addDays(today, -8), resultDue: addDays(today, 37), note: 'Sample: the revision went in eight days ago.' },
    // The revision is due today
    { title: 'Energy-aware edge scheduling', group: 'IoT & edge', members: who(2, 6), start: addDays(today, -280), status: 'submitted',
      target: other('IEEE IoT-J', addDays(today, -150), addDays(today, -35)), history: [],
      revision: true, revisionOn: addDays(today, -35), revisionDue: today, resultDue: addDays(today, 45), note: 'Sample: the revision is due today.' },

    // Decided
    { title: 'Sandbox policy synthesis', group: 'Container security', members: withProf(who(2)), start: addDays(today, -280), status: 'accepted', target: won1 ? target(won1) : null, history: past(won1, 'accepted'),
      // Dates still ahead, one of them the authors' own: they show on the Timeline and in the Inbox
      after: [{ label: 'Camera-ready', date: addDays(today, 8) }, { label: 'Registration', date: addDays(today, 20) }, { label: 'Travel grant form', date: addDays(today, 33) }].filter((x) => !won1?.event || x.date < won1.event),
      links: [link('overleaf', 'sandbox-policy'), link('github', 'sandbox-policy')] },
    { title: 'Log template drift', group: 'Log analysis', members: who(3, 4), start: addDays(today, -400), status: 'accepted', target: won2 ? target(won2) : null, history: [...past(driftTry, 'rejected'), ...past(won2, 'accepted')],
      // Dates that have already gone by, as they fell between the notification and the conference
      after: won2?.noti ? [{ label: 'Camera-ready', date: addDays(won2.noti, 21) }, { label: 'Registration', date: addDays(won2.noti, 35) }].filter((x) => !won2.event || x.date < won2.event) : [] },
    { title: 'Power capping on shared GPUs', group: 'Resource monitoring', members: gone ? [gone, ...who(5)] : who(5), start: addDays(today, -260), status: 'accepted',
      target: other('KSC 2026', addDays(today, -90), addDays(today, -40)), history: [{ label: 'KSC 2026', deadline: addDays(today, -90), result: 'accepted', date: addDays(today, -40) }],
      note: 'With a graduate who has since left the lab.' },
    { title: 'Sensor firmware diffing', group: 'IoT & edge', members: who(1), start: addDays(today, -250), status: 'rejected', target: lost1 ? target(lost1) : null, history: past(lost1, 'rejected'),
      note: 'Just came back. Pick the next venue.' },
    { title: 'GPU sharing fairness', group: 'Resource monitoring', members: who(5, 6), start: addDays(today, -210), status: 'rejected', target: lost2 ? target(lost2) : null, history: past(lost2, 'rejected') },
    { title: 'Flaky test root causes', group: 'Log analysis', members: who(0, 2, 4), start: addDays(today, -600), status: 'rejected', target: lost3 ? target(lost3) : null,
      history: [...past(flakyTry1, 'rejected'), ...past(flakyTry2, 'rejected'), ...past(lost3, 'rejected')],
      note: 'Rejected again. Decide whether to split it into two papers.' },
  ]
  // Work starts well before the first submission, whatever the real dates turned out to be: a paper that was
  // submitted always shows a stretch of writing first.
  const began = (p: Draft) => {
    const sent = [...p.history.map((h) => h.deadline), ...(p.target && p.status !== 'writing' ? [p.target.deadline] : [])].filter(Boolean).sort()[0]
    return sent && p.start > addDays(sent, -90) ? addDays(sent, -120) : p.start
  }
  const papers: Paper[] = drafts.map((p, i) => ({ note: '', links: [], ...p, start: began(p), link: '', id: `${DEMO_PREFIX}p${i + 1}` }))

  // ---------- deadlines a person saved, in each state ----------
  // Built on collected rows that nobody has saved, one conference each, so removing the samples simply
  // reveals the collected values again.
  const taken = new Set<string>()
  const one = (ok: (r: Row) => boolean) => {
    const r = rows.find((x) => ok(x) && !taken.has(x.confId))
    if (r) taken.add(r.confId)
    return r
  }
  const open = (r: Row) => r.virtual && r.status === 'auto' && r.deadline > addDays(today, 20)
  const owners = (r: Row) => r.conf.owner || people[0] || ''
  const asDoc = (r: Row, note: string, patch: Partial<Deadline> = {}): Deadline => ({
    id: `${DEMO_PREFIX}d-${r.id}`, confId: r.confId, year: r.year, round: r.round, abstract: r.abstract, deadline: r.deadline, noti: r.noti,
    event: r.event, location: r.location, url: r.url, status: 'verified', checkedAt: today, checkedBy: owners(r), source: 'manual', note, ...patch,
  })
  const docs: (Deadline | undefined | false)[] = []
  const add = (r: Row | undefined, make: (r: Row) => Deadline | Deadline[]) => r && docs.push(...[make(r)].flat())
  // Checked a day or two ago, and checked so long ago that it is due another look
  add(one(open), (r) => asDoc(r, 'Sample: checked yesterday.', { checkedAt: addDays(today, -1) }))
  add(one(open), (r) => asDoc(r, 'Sample: checked two days ago.', { checkedAt: addDays(today, -2) }))
  add(one(open), (r) => asDoc(r, 'Sample: checked two months ago.', { checkedAt: addDays(today, -60) }))
  add(one(open), (r) => asDoc(r, 'Sample: checked eleven weeks ago.', { checkedAt: addDays(today, -78) }))
  // Saved with the old date, then the collector found a later one → Changed (a deadline extension)
  add(one(open), (r) => asDoc(r, 'Sample: saved a week earlier than the collector now says, as after an extension. Shows Changed.',
    { deadline: addDays(r.deadline, -7), abstract: r.abstract ? addDays(r.abstract, -7) : '', checkedAt: addDays(today, -12) }))
  // …and the same for a notification date alone
  add(one((r) => open(r) && !!r.noti), (r) => asDoc(r, 'Sample: the notification date was saved ten days earlier than the collector now says. Shows Changed.',
    { noti: addDays(r.noti, -10), checkedAt: addDays(today, -9) }))
  // A difference the person has already looked at and decided to keep: no Changed until the collector moves again
  add(one(open), (r) => asDoc(r, 'Sample: three days earlier than the collector, kept on purpose (the lab submits early). No Changed mark.',
    { deadline: addDays(r.deadline, -3), checkedAt: addDays(today, -5), autoSig: autoSig(r) }))
  // A closing time and zone typed in by a person
  add(one(open), (r) => asDoc(r, 'Sample: closing time entered by hand, 17:00 Pacific.', { time: '17:00', tz: 'PT', checkedAt: addDays(today, -3) }))
  // No notification date announced: the person saved a guess, shown like an estimate
  add(one((r) => open(r) && !r.noti), (r) => asDoc(r, 'Sample: the notification date is a guess, not yet announced.',
    { noti: addDays(r.deadline, 75), notiEstimated: true, checkedAt: addDays(today, -4) }))
  // Under review with the notification date a guess (the paper "Kernel lockdown policies" is sent there)
  add(rev5, (r) => asDoc(r, 'Sample: under review, and the notification date is a guess.', { noti: rev5Noti, notiEstimated: true, checkedAt: addDays(today, -20) }))
  // Dates a person entered before any collector had them: the estimate gives way to the saved row
  add(one((r) => r.status === 'estimated' && r.deadline > addDays(today, 60)), (r) => asDoc(r, 'Sample: entered from the call for papers before the collectors had it. Replaces the estimate.',
    { deadline: addDays(r.deadline, 4), abstract: r.abstract ? addDays(r.abstract, 4) : '', noti: r.noti ? addDays(r.noti, 4) : '', location: '', url: '', checkedAt: addDays(today, -2) }))
  // A deadline of its own for a side track, ten days after the main one: it stays a separate row
  add(one((r) => open(r) && r.deadline > addDays(today, 30)), (r) => asDoc(r, 'Sample: a poster track added by hand. The main deadline above it is still collected.',
    { id: `${DEMO_PREFIX}d-poster-${r.id}`, round: 'Poster', added: true, abstract: '', deadline: addDays(r.deadline, 10), noti: r.noti ? addDays(r.noti, 10) : '', checkedAt: addDays(today, -4) }))
  add(one((r) => r.virtual && r.status === 'auto' && r.deadline < addDays(today, -15) && r.deadline > addDays(today, -90)), (r) =>
    asDoc(r, 'Sample: a closed deadline that was checked before it closed.', { checkedAt: addDays(r.deadline, -30) }))
  const deadlines = docs.filter(Boolean) as Deadline[]

  return { members: extra, papers, deadlines }
}

/** Members whose role is unset get one, so the sample groups sensibly on the Timeline. */
export function withSampleRoles(members: Member[]): Member[] {
  const fill: Role[] = ['PhD', 'MS']
  return members.map((m, i) => (m.role ? m : { ...m, role: fill[i % 2] }))
}

/**
 * Sign-in list for the sample members (local mode's rehearsal of the Admin area), in every state:
 * signed in, listed but not signed in yet, not listed, and one with admin rights.
 */
export function demoSignIn(members: Member[]): Record<string, { email: string; seen: boolean; admin: boolean }> {
  const state: Record<string, { seen: boolean; admin: boolean } | null> = {
    m1: { seen: true, admin: true }, // the postdoc helps run the list
    m2: { seen: true, admin: false },
    m5: { seen: false, admin: false }, // listed last week, has not signed in yet
    m3: { seen: true, admin: false },
    m6: { seen: false, admin: false },
    m4: null, // an undergraduate who was never listed
    m7: null, // a graduate, taken off the list
    m8: null,
  }
  const out: Record<string, { email: string; seen: boolean; admin: boolean }> = {}
  for (const m of members) {
    const key = m.id.slice(DEMO_PREFIX.length)
    const st = state[key]
    if (isDemo(m) && st) out[m.id] = { email: `sample.${key}@example.com`, ...st }
  }
  return out
}
