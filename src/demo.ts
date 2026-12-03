import { addDays, rowLabel } from './logic'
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
 *  - members in every role (the students among them take a share of the conferences as owners),
 *  - papers in every status: no venue yet, due this week, two papers on one deadline, an estimated date,
 *    a venue that is not tracked (a journal, a domestic conference), under review, in revision with its own dates,
 *    a result due within days, accepted with dates to keep, rejected once and three times,
 *  - deadlines in every trust state (freshly verified, verified long ago, disagreeing with the collector).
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
  ].filter((m) => !members.some((x) => x.name === m.name)) as Member[]
  const all = [...members, ...extra]

  // ---------- papers ----------
  const target = (r: Row): PaperTarget => ({ confId: r.confId, label: rowLabel(r), deadline: r.deadline, noti: r.noti })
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
  const people = all.filter((m) => m.role !== 'Professor' && m.role !== 'Alumni').map((m) => m.name)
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
  const rev1 = pick(inReview, ['eurosys', 'conext', 'asplos'])
  const rev2 = pick(inReview, ['fast', 'nsdi', 'www'])
  const rev3 = pick(inReview, ['sigmetrics', 'icde', 'infocom'])
  const won1 = pick(decided, ['socc', 'ccs', 'imc'])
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

    // Under review
    { title: 'Tail latency of serverless chains', group: 'Resource monitoring', members: withProf(who(4, 0)), start: addDays(today, -200), status: 'submitted', target: due ? target(due) : null, history: [],
      note: 'Result expected within days.' },
    { title: 'MicroVM for IoT gateways', group: 'IoT & edge', members: withProf(who(1)), start: addDays(today, -230), status: 'submitted', target: rev1 ? target(rev1) : null, history: [], links: [link('overleaf', 'microvm')] },
    { title: 'Web crawling at the edge', group: 'IoT & edge', members: who(0, 6), start: addDays(today, -420), status: 'submitted', target: rev2 ? target(rev2) : null, history: past(crawlTry, 'rejected') },
    // In revision: its own dates, the conference's are not touched
    { title: 'Burst-aware autoscaling', group: 'Resource monitoring', members: who(3, 5), start: addDays(today, -140), status: 'submitted', target: rev3 ? target(rev3) : null, history: [],
      revision: true, revisionOn: addDays(today, -18), revisionDue: addDays(today, 24), resultDue: addDays(today, 66), note: 'Major revision: one more workload and a cost model.' },
    // A journal: submitted, with the result date the authors typed
    { title: 'Survey of container escape defences', group: 'Container security', members: withProf(who(2, 3)), start: addDays(today, -330), status: 'submitted',
      target: other('IEEE TDSC', addDays(today, -75), addDays(today, 50)), history: [], links: [link('overleaf', 'escape-survey')] },

    // Decided
    { title: 'Sandbox policy synthesis', group: 'Container security', members: withProf(who(2)), start: addDays(today, -280), status: 'accepted', target: won1 ? target(won1) : null, history: past(won1, 'accepted'),
      // Dates to keep after the result: between the notification and the conference itself, as they really fall
      after: won1?.noti ? [{ label: 'Camera-ready', date: addDays(won1.noti, 21) }, { label: 'Registration', date: addDays(won1.noti, 35) }].filter((x) => !won1.event || x.date < won1.event) : [],
      links: [link('overleaf', 'sandbox-policy'), link('github', 'sandbox-policy')] },
    { title: 'Log template drift', group: 'Log analysis', members: who(3, 4), start: addDays(today, -400), status: 'accepted', target: won2 ? target(won2) : null, history: [...past(driftTry, 'rejected'), ...past(won2, 'accepted')] },
    { title: 'Power capping on shared GPUs', group: 'Resource monitoring', members: gone ? [gone, ...who(5)] : who(5), start: addDays(today, -260), status: 'accepted',
      target: other('KSC 2026', addDays(today, -90), addDays(today, -40)), history: [{ label: 'KSC 2026', deadline: addDays(today, -90), result: 'accepted', date: addDays(today, -40) }],
      note: 'With a graduate who has since left the lab.' },
    { title: 'Sensor firmware diffing', group: 'IoT & edge', members: who(1), start: addDays(today, -250), status: 'rejected', target: lost1 ? target(lost1) : null, history: past(lost1, 'rejected'),
      note: 'Just came back. Pick the next venue.' },
    { title: 'GPU sharing fairness', group: 'Resource monitoring', members: who(5, 6), start: addDays(today, -210), status: 'rejected', target: lost2 ? target(lost2) : null, history: past(lost2, 'rejected') },
    { title: 'Flaky test root causes', group: 'Log analysis', members: who(0, 2, 4), start: addDays(today, -600), status: 'rejected', target: lost3 ? target(lost3) : null,
      history: [
        { label: 'ICSE 2026', deadline: addDays(today, -480), result: 'rejected', date: addDays(today, -400) },
        { label: 'FSE 2026', deadline: addDays(today, -350), result: 'rejected', date: addDays(today, -270) },
        ...past(lost3, 'rejected'),
      ], note: 'Three rejections. Decide whether to split it into two papers.' },
  ]
  // Work starts well before the first submission, whatever the real dates turned out to be: a paper that was
  // submitted always shows a stretch of writing first.
  const began = (p: Draft) => {
    const sent = [...p.history.map((h) => h.deadline), ...(p.target && p.status !== 'writing' ? [p.target.deadline] : [])].filter(Boolean).sort()[0]
    return sent && p.start > addDays(sent, -90) ? addDays(sent, -120) : p.start
  }
  const papers: Paper[] = drafts.map((p, i) => ({ note: '', links: [], ...p, start: began(p), link: '', id: `${DEMO_PREFIX}p${i + 1}` }))

  // ---------- deadlines in each trust state ----------
  // Only collected-but-unsaved rows are used, so removing the samples simply reveals the collected values again.
  const candidates = rows.filter((r) => r.virtual && r.status === 'auto' && r.deadline > addDays(today, 20))
  const owners = (r: Row) => r.conf.owner || people[0] || ''
  const asDoc = (r: Row, patch: Partial<Deadline>): Deadline => ({
    id: `${DEMO_PREFIX}d-${r.id}`, confId: r.confId, year: r.year, round: r.round, abstract: r.abstract, deadline: r.deadline, noti: r.noti,
    event: r.event, location: r.location, url: r.url, status: 'verified', checkedAt: today, checkedBy: owners(r), source: 'manual', note: '', ...patch,
  })
  const deadlines: Deadline[] = [
    ...candidates.slice(0, 3).map((r, i) => asDoc(r, { checkedAt: addDays(today, -1 - i) })), // freshly verified
    ...candidates.slice(3, 6).map((r, i) => asDoc(r, { checkedAt: addDays(today, -60 - i * 9) })), // verified long ago
    // verified with the old date, then the collector found a later one → Changed (a deadline extension)
    ...candidates.slice(6, 8).map((r) => asDoc(r, { deadline: addDays(r.deadline, -7), abstract: r.abstract ? addDays(r.abstract, -7) : '', checkedAt: addDays(today, -12) })),
  ]

  return { members: extra, papers, deadlines }
}

/** Members whose role is unset get one, so the sample groups sensibly on the Timeline. */
export function withSampleRoles(members: Member[]): Member[] {
  const fill: Role[] = ['PhD', 'MS']
  return members.map((m, i) => (m.role ? m : { ...m, role: fill[i % 2] }))
}
