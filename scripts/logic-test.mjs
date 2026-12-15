// Scenario tests for src/logic.ts: how deadlines, collected rounds, estimates and paper targets are told to be
// the same round. Run with `npm test`; the deploy workflow runs it before every build.
//
// Each case is a small made-up conference "X". Nothing here reads the network or the real data files except the
// last case, which builds the rows of the repository's own collected data as a smoke test.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'logic-test-')), 'logic.mjs')
await build({ entryPoints: ['src/logic.ts'], bundle: true, format: 'esm', outfile: out, logLevel: 'error' })
const L = await import(pathToFileURL(out).href)

const TODAY = '2026-12-11'
const conf = { id: 'x', acronym: 'X', name: 'X conf', area: 'Sys', kiise: '', bk: null, blind: '', owner: '' }
/** A collected round. */
const R = (deadline, more = {}) => ({ abstract: '', deadline, noti: '', ...more })
/** Collected data: { 2027: [rounds], 2028: [rounds] } as the conference site states it. */
const site = (editions) => ({
  site: { x: Object.entries(editions).map(([year, rounds]) => ({ year: Number(year), url: 'https://x.org', rounds, evidence: [], fetchedAt: TODAY, place: '', event: '' })) },
})
/** A stored deadline, confirmed by a person unless said otherwise. */
const D = (deadline, more = {}) => ({
  id: 'd' + deadline + (more.round ?? ''), confId: 'x', year: 2027, round: '', abstract: '', deadline, noti: '', event: '', location: '', url: '',
  status: 'verified', checkedAt: TODAY, checkedBy: 'me', source: 'manual', note: '', ...more,
})
const rows = (stored, auto, today = TODAY) => {
  const list = L.buildRows([conf], stored, auto, today)
  assert.equal(new Set(list.map((r) => r.key)).size, list.length, 'every row has its own name')
  assert.equal(new Set(list.map((r) => r.id)).size, list.length, 'every row has its own id')
  return list
}
/** Rows in short: "2027 1/2 2027-01-10 verified!" (the ! marks Changed). */
const brief = (list) => list.map((r) => `${r.year} ${r.round || '-'} ${r.deadline} ${r.status}${r.autoDiff ? '!' : ''}`)
const paper = (target, status = 'writing') => ({ id: 'p', title: 'P', group: '', members: [], start: '', status, target, history: [], note: '', link: '' })
const follow = (target, list, status) => L.syncTargets([paper(target, status)], list)[0].target

const cases = []
const test = (name, fn) => cases.push([name, fn])

// ---------- a stored deadline and the collected round of the same name ----------
test('a deadline extended by two weeks stays one row, marked Changed', () => {
  const list = rows([D('2027-03-01')], site({ 2027: [R('2027-03-15')] }))
  assert.deepEqual(brief(list.filter((r) => r.year === 2027)), ['2027 - 2027-03-01 verified!'])
  assert.equal(list[0].autoDiff.deadline, '2027-03-15')
})
test('a deadline that moves three months is still the same row', () => {
  const list = rows([D('2027-03-01')], site({ 2027: [R('2027-06-10')] }))
  assert.deepEqual(brief(list), ['2027 - 2027-03-01 verified!'])
})
test('monthly rounds: a stored round moved ten days does not swallow its neighbour', () => {
  const months = ['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01'].map((d) => R(d))
  const list = rows([D('2027-01-11')], site({ 2027: months })).filter((r) => r.year === 2027)
  assert.deepEqual(brief(list), ['2027 1/5 2026-11-01 auto', '2027 2/5 2026-12-01 auto', '2027 3/5 2027-01-11 verified!', '2027 4/5 2027-02-01 auto', '2027 5/5 2027-03-01 auto'])
  assert.equal(list[2].autoDiff.deadline, '2027-01-01')
})
test('two collected rounds two weeks apart are two rows', () => {
  assert.deepEqual(brief(rows([], site({ 2027: [R('2027-03-01'), R('2027-03-15')] }))), ['2027 1/2 2027-03-01 auto', '2027 2/2 2027-03-15 auto'])
})
test('a whole edition that shifts by four months is paired in order, not crosswise', () => {
  const list = rows([D('2027-01-10'), D('2027-06-10')], site({ 2027: [R('2027-05-01'), R('2027-09-01')] }))
  assert.deepEqual(list.map((r) => [r.deadline, r.autoDiff?.deadline]), [['2027-01-10', '2027-05-01'], ['2027-06-10', '2027-09-01']])
})
test('a round is announced after the first was confirmed: a new row next to the stored one', () => {
  assert.deepEqual(brief(rows([D('2027-01-10')], site({ 2027: [R('2027-01-10'), R('2027-06-01')] }))), ['2027 1/2 2027-01-10 verified', '2027 2/2 2027-06-01 auto'])
})
test('the site drops a round: the stored rows stay, the nearer one is the round that is left', () => {
  const list = rows([D('2027-01-10'), D('2027-06-10')], site({ 2027: [R('2027-06-20')] }))
  assert.deepEqual(brief(list), ['2027 1/2 2027-01-10 verified', '2027 2/2 2027-06-10 verified!'])
})
test('the same deadline in another edition is not this one', () => {
  const list = rows([D('2026-03-01', { year: 2026 })], site({ 2027: [R('2027-03-01')] }))
  assert.deepEqual(brief(list), ['2026 - 2026-03-01 verified', '2027 - 2027-03-01 auto'])
})
test('an unconfirmed stored row shows the collected dates', () => {
  const list = rows([D('2027-03-01', { status: 'estimated' })], site({ 2027: [R('2027-03-09', { noti: '2027-05-01' })] }))
  assert.deepEqual(brief(list), ['2027 - 2027-03-09 auto'])
  assert.equal(list[0].virtual, false)
})
test('a row that is not stored yet never takes the id of a stored deadline', () => {
  const list = rows([D('2027-06-10', { id: 'x-2027-1' })], site({ 2027: [R('2027-01-10'), R('2027-06-10')] }))
  assert.deepEqual(brief(list), ['2027 1/2 2027-01-10 auto', '2027 2/2 2027-06-10 verified'])
})

// ---------- Changed ----------
test('only the closing time changes: Changed, with the new time', () => {
  const list = rows([D('2027-03-01', { time: '17:00', tz: 'PT' })], site({ 2027: [R('2027-03-01', { time: '23:59', tz: 'AoE' })] }))
  assert.deepEqual(L.diffParts(list[0]), [{ label: 'Closing time', value: '23:59 AoE' }])
})
test('the same moment under another zone name is no change', () => {
  const list = rows([D('2027-03-01', { time: '23:59', tz: 'UTC-12' })], site({ 2027: [R('2027-03-01', { time: '23:59', tz: 'AoE' })] }))
  assert.equal(list[0].autoDiff, undefined)
})
test('a date saved by hand is not Changed until the collected date changes again', () => {
  const seen = rows([], site({ 2027: [R('2027-03-01')] }))[0].autoNow
  assert.equal(rows([D('2027-03-06', { autoSig: seen })], site({ 2027: [R('2027-03-01')] }))[0].autoDiff, undefined)
  assert.equal(rows([D('2027-03-06', { autoSig: seen })], site({ 2027: [R('2027-03-03')] }))[0].autoDiff.deadline, '2027-03-03')
})
test('a deadline that has closed on both sides raises nothing', () => {
  assert.equal(rows([D('2026-10-01')], site({ 2027: [R('2026-10-05')] }))[0].autoDiff, undefined)
})

// ---------- side tracks ----------
test('a poster track closing on the main track\'s day is its own round', () => {
  const list = rows([D('2027-03-01', { round: 'Poster', added: true })], site({ 2027: [R('2027-03-01')] }))
  assert.deepEqual(list.map((r) => `${L.rowLabel(r)} ${r.status} ${r.track}`).sort(), ['X (Poster) verified +poster', 'X auto '])
  const main = list.find((r) => !r.track), poster = list.find((r) => r.track)
  assert.equal(L.aimsAt(L.targetOf(poster), main, list), false)
  assert.equal(L.aimsAt(L.targetOf(poster), poster, list), true)
})
test('a side track is not carried to next year', () => {
  const list = rows([D('2026-03-01', { year: 2026, round: 'Poster', added: true })], null)
  assert.deepEqual(brief(list), ['2026 Poster 2026-03-01 verified'])
})

// ---------- estimates ----------
test('one round a year: the closed round is shown a year on, as the next edition', () => {
  assert.deepEqual(brief(rows([], site({ 2026: [R('2026-04-01', { noti: '2026-07-01' })] }))), ['2026 - 2026-04-01 auto', '2027 - 2027-04-01 estimated'])
})
test('an estimate carries the place and days its edition has already announced', () => {
  const auto = site({ 2026: [R('2026-04-01')] })
  auto.site.x[0].place = 'Rome, Italy'
  auto.site.x.push({ year: 2027, url: 'https://x.org/2027', rounds: [], evidence: [], fetchedAt: TODAY, place: 'Naples, Italy', event: '2027-11-30' })
  const est = rows([], auto).find((r) => r.status === 'estimated')
  assert.deepEqual([est.year, est.deadline, est.location, est.event, est.url], [2027, '2027-04-01', 'Naples, Italy', '2027-11-30', 'https://x.org/2027'])
  // Nothing announced for the edition: no place, as before.
  assert.equal(rows([], site({ 2026: [R('2026-04-01')] })).find((r) => r.status === 'estimated').location, '')
})
test('the announced date replaces the estimate however far off it is', () => {
  assert.deepEqual(brief(rows([], site({ 2026: [R('2026-04-01')], 2027: [R('2027-07-20')] }))), ['2026 - 2026-04-01 auto', '2027 - 2027-07-20 auto'])
})
test('two rounds, one closed: only that one is estimated for the next edition', () => {
  const list = rows([], site({ 2027: [R('2026-08-01'), R('2027-02-01')] }))
  assert.deepEqual(brief(list), ['2027 1/2 2026-08-01 auto', '2027 2/2 2027-02-01 auto', '2028 1/2 2027-08-01 estimated'])
})
test('twelve rounds a year keep their numbers into the next edition', () => {
  const months = ['04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m) => R(`2026-${m}-01`)).concat(['01', '02', '03'].map((m) => R(`2027-${m}-01`)))
  const est = rows([], site({ 2027: months })).filter((r) => r.status === 'estimated')
  assert.deepEqual(est.map((r) => `${r.round} ${r.deadline}`), ['1/12 2027-04-01', '2/12 2027-05-01', '3/12 2027-06-01', '4/12 2027-07-01', '5/12 2027-08-01', '6/12 2027-09-01', '7/12 2027-10-01', '8/12 2027-11-01', '9/12 2027-12-01'])
})
test('a later round the site has not announced yet is still expected (summer out, winter "TBD")', () => {
  const list = rows([], site({ 2026: [R('2025-09-03'), R('2026-03-13')], 2027: [R('2026-09-02', { noti: '2026-11-19' })] }))
  assert.deepEqual(brief(list), ['2026 2/2 2026-03-13 auto', '2027 1/2 2026-09-02 auto', '2027 2/2 2027-03-13 estimated', '2028 1/2 2027-09-02 estimated'])
})
test('two cycles folded into one are not expected twice (results come after the second would have closed)', () => {
  const list = rows([], site({ 2026: [R('2025-12-16'), R('2026-02-09')], 2027: [R('2026-12-07', { noti: '2027-03-12' })] }))
  assert.deepEqual(brief(list), ['2026 1/2 2025-12-16 auto', '2026 2/2 2026-02-09 auto', '2027 - 2026-12-07 auto', '2028 - 2027-12-07 estimated'])
})
test('a round the new edition dropped before its first is not expected', () => {
  const list = rows([], site({ 2026: [R('2025-11-14'), R('2026-07-18')], 2027: [R('2027-06-30')] }))
  assert.deepEqual(brief(list).filter((s) => s.startsWith('2027') || s.startsWith('2028')), ['2027 - 2027-06-30 auto'])
})
test('an expected round whose day passes unannounced is gone, also from the next edition', () => {
  const list = rows([], site({ 2026: [R('2025-09-03'), R('2026-03-13')], 2027: [R('2026-09-02', { noti: '2026-11-19' })] }), '2027-03-20')
  assert.deepEqual(brief(list).filter((s) => s.includes('estimated')), ['2028 - 2027-09-02 estimated'])
})
test('more rounds than last year: all are listed, and all carried on', () => {
  const list = rows([], site({ 2025: [R('2024-09-17')], 2026: [R('2026-03-18'), R('2026-09-16')] }))
  assert.deepEqual(brief(list).slice(-4), ['2026 1/2 2026-03-18 auto', '2026 2/2 2026-09-16 auto', '2027 1/2 2027-03-18 estimated', '2027 2/2 2027-09-16 estimated'])
})
test('a year with no news: carried a second year, and a third, then dropped', () => {
  const old = (d) => brief(rows([], site({ 2025: [R(d)] }))).filter((s) => s.includes('estimated'))
  assert.deepEqual(old('2025-10-16'), ['2027 - 2027-10-16 estimated'])
  assert.deepEqual(old('2024-10-16'), ['2028 - 2027-10-16 estimated'])
  assert.deepEqual(old('2022-10-16'), [])
})
test('a conference kept by hand, with nothing collected, is estimated the same way', () => {
  const list = rows([D('2026-02-01', { year: 2026 }), D('2026-08-01', { year: 2026 })], null)
  assert.deepEqual(brief(list), ['2026 1/2 2026-02-01 verified', '2026 2/2 2026-08-01 verified', '2027 1/2 2027-02-01 estimated', '2027 2/2 2027-08-01 estimated'])
})
test('an estimate someone replaced with real dates is the edition\'s round, and the announced date is checked against it', () => {
  const list = rows([D('2027-05-01', { year: 2027 })], site({ 2026: [R('2026-04-01')], 2027: [R('2027-05-20')] }))
  assert.deepEqual(brief(list), ['2026 - 2026-04-01 auto', '2027 - 2027-05-01 verified!'])
})

// ---------- papers ----------
test('a paper aimed at an estimate follows the announced date, four months away', () => {
  const before = rows([], site({ 2026: [R('2026-04-01')] }))
  const t = L.targetOf(before.find((r) => r.status === 'estimated'))
  const after = rows([], site({ 2026: [R('2026-04-01')], 2027: [R('2027-08-01', { noti: '2027-10-01' })] }))
  assert.deepEqual([follow(t, after).deadline, follow(t, after).noti], ['2027-08-01', '2027-10-01'])
})
test('a paper follows an extension, and its notification date', () => {
  const t = L.targetOf(rows([], site({ 2027: [R('2027-03-01', { noti: '2027-05-01' })] }))[0])
  const now = follow(t, rows([], site({ 2027: [R('2027-03-08', { noti: '2027-05-10' })] })))
  assert.deepEqual([now.deadline, now.noti], ['2027-03-08', '2027-05-10'])
})
test('monthly rounds: a paper stays with its own round when that round moves', () => {
  const months = (jan) => ['2026-11-01', '2026-12-01', jan, '2027-02-01', '2027-03-01'].map((d) => R(d))
  const t = L.targetOf(rows([], site({ 2027: months('2027-01-01') })).find((r) => r.deadline === '2027-01-01'))
  assert.equal(follow(t, rows([], site({ 2027: months('2027-01-20') }))).deadline, '2027-01-20')
})
test('a paper aimed at an expected second round follows it when it is announced', () => {
  const partly = { 2026: [R('2025-09-03'), R('2026-03-13')], 2027: [R('2026-09-02', { noti: '2026-11-19' })] }
  const t = L.targetOf(rows([], site(partly)).find((r) => r.deadline === '2027-03-13'))
  const full = { ...partly, 2027: [R('2026-09-02', { noti: '2026-11-19' }), R('2027-04-20')] }
  assert.deepEqual([follow(t, rows([], site(full))).deadline, follow(t, rows([], site(full))).label], ['2027-04-20', 'X R2/2'])
})
test('the edition turns out to have one round where two were expected: the paper goes to the nearest round of that edition', () => {
  const t = L.targetOf(rows([], site({ 2026: [R('2026-02-01'), R('2026-08-01')] })).find((r) => r.deadline === '2027-08-01'))
  assert.equal(t.label, 'X R2/2')
  // (its results come in September, after the second round would have closed: the edition has the one round)
  const now = follow(t, rows([], site({ 2026: [R('2026-02-01'), R('2026-08-01')], 2027: [R('2027-05-01', { noti: '2027-09-01' })] })))
  assert.deepEqual([now.deadline, now.label, now.of], ['2027-05-01', 'X', 1])
})
test('a round is added before the one a paper is aimed at: the paper keeps its date, not its number', () => {
  const t = L.targetOf(rows([], site({ 2027: [R('2027-06-01')] }))[0])
  const now = follow(t, rows([], site({ 2027: [R('2027-01-10'), R('2027-06-01')] })))
  assert.deepEqual([now.deadline, now.label], ['2027-06-01', 'X R2/2'])
})
test('a paper with a result keeps what it was sent to', () => {
  const t = L.targetOf(rows([], site({ 2027: [R('2027-03-01')] }))[0])
  const later = rows([], site({ 2027: [R('2027-03-20')] }))
  assert.equal(follow(t, later, 'rejected').deadline, '2027-03-01')
  assert.equal(follow(t, later, 'submitted').deadline, '2027-03-20')
})
test('a paper still being written whose edition is no longer listed moves to the nearest round', () => {
  const t = L.targetOf(rows([], site({ 2025: [R('2025-10-16')] })).find((r) => r.status === 'estimated'))
  assert.equal(t.year, 2027)
  const now = follow(t, rows([], site({ 2025: [R('2025-10-16')], 2026: [R('2027-01-15')] })))
  assert.deepEqual([now.year, now.deadline], [2026, '2027-01-15'])
})
test('a target saved before rounds had names is found by its date, and given its name', () => {
  const list = rows([], site({ 2027: [R('2027-03-01'), R('2027-09-01')] }))
  const now = follow({ confId: 'x', label: 'X R2/2', deadline: '2027-09-01', noti: '' }, list)
  assert.deepEqual([now.year, now.seq, now.of], [2027, 2, 2])
})
test('a venue that is not tracked is left as typed', () => {
  const t = { confId: '', label: 'KCC 2027', deadline: '2027-01-25', noti: '' }
  assert.equal(follow(t, rows([], site({ 2027: [R('2027-01-25')] }))), t)
})
test('nothing to follow: the same list of papers is handed back', () => {
  const list = rows([], site({ 2027: [R('2027-03-01')] }))
  const papers = [paper(L.targetOf(list[0]))]
  assert.equal(L.syncTargets(papers, list), papers)
})

// ---------- pairing ----------
test('pairing keeps the order and takes the nearest dates', () => {
  assert.deepEqual(L.alignDates(['2027-01-10', '2027-06-10'], ['2027-05-01', '2027-09-01']), [[0, 0], [1, 1]])
  assert.deepEqual(L.alignDates(['2027-06-10'], ['2027-01-01', '2027-06-01', '2027-12-01']), [[0, 1]])
  assert.deepEqual(L.alignDates(['2027-01-01', '2027-06-01', '2027-12-01'], ['2027-11-20']), [[2, 0]])
  assert.deepEqual(L.alignDates([], ['2027-01-01']), [])
})

// ---------- owners ----------
test('conferences are shared out among the students, and an owner who left the list is replaced', () => {
  const confs = ['A', 'B', 'C', 'D'].map((a) => ({ ...conf, id: a.toLowerCase(), acronym: a, owner: a < 'C' ? 'Gone' : 'Kim' }))
  const moved = L.shareOwners(confs, [{ id: '1', name: 'Kim', role: 'PhD' }, { id: '2', name: 'Lee', role: 'MS' }])
  assert.deepEqual(moved.map((c) => `${c.acronym} ${c.owner}`), ['A Lee', 'B Lee'])
})
test('an MS/PhD student takes a share too, and an odd conference goes to MS, then MS/PhD, then PhD', () => {
  const people = [{ id: '1', name: 'Kim', role: 'PhD' }, { id: '2', name: 'Park', role: 'MS/PhD' }, { id: '3', name: 'Lee', role: 'MS' }]
  assert.equal(L.ownsConfs(people[1]), true)
  const share = (n) => {
    const confs = Array.from({ length: n }, (_, i) => ({ ...conf, id: `c${i}`, acronym: `C${i}`, owner: '' }))
    const count = {}
    for (const c of L.shareOwners(confs, people)) count[c.owner] = (count[c.owner] ?? 0) + 1
    return `Lee ${count.Lee ?? 0}, Park ${count.Park ?? 0}, Kim ${count.Kim ?? 0}`
  }
  assert.equal(share(3), 'Lee 1, Park 1, Kim 1')
  assert.equal(share(4), 'Lee 2, Park 1, Kim 1')
  assert.equal(share(5), 'Lee 2, Park 2, Kim 1')
})
test('with no student on the list, an owner picked by hand stays and a name that left the list is taken off', () => {
  const confs = [{ ...conf, id: 'a', owner: 'Prof' }, { ...conf, id: 'b', owner: 'Gone' }, { ...conf, id: 'c', owner: '' }]
  assert.deepEqual(L.shareOwners(confs, [{ id: '1', name: 'Prof', role: 'Professor' }]).map((c) => `${c.id} "${c.owner}"`), ['b ""'])
})

// ---------- small rules ----------
test('a site address typed without https:// still opens that site', () => {
  assert.deepEqual(['sosp.org', ' https://a.org/x ', 'HTTP://a.org', '//a.org', 'javascript:alert(1)', ''].map(L.siteUrl),
    ['https://sosp.org', 'https://a.org/x', 'HTTP://a.org', 'https://a.org', 'https://javascript:alert(1)', ''])
})
test('a search in quotes names acronyms exactly', () => {
  assert.deepEqual(L.quotedTerms('sec'), [])
  assert.deepEqual(L.quotedTerms('"SEC"'), ['sec'])
  assert.deepEqual(L.quotedTerms('"sec'), ['sec']) // still being typed
  assert.deepEqual(L.quotedTerms(' "sec"  "USENIX Security" more'), ['sec', 'usenix security'])
  assert.deepEqual(L.quotedTerms('\u201csec\u201d'), ['sec']) // the curly quotes a phone types
  assert.deepEqual(L.quotedTerms('""'), [])
  const hit = (acronym, q) => L.isNamed(acronym, L.quotedTerms(q))
  assert.deepEqual(['SEC', 'IFIP-SEC', 'SECON', 'USENIX Security'].map((a) => hit(a, '"sec"')), [true, false, false, false])
  assert.deepEqual(['CCS', 'AsiaCCS', 'ICS'].map((a) => hit(a, '"ccs" "ics"')), [true, false, true])
  assert.equal(hit('SIGMOD (Poster)', '"sigmod"'), true) // a conference stored with its track in the name
})
test('a place gets the flag of its country, the first one when it names several cities', () => {
  const code = (p) => [...L.flagOf(p)].map((c) => String.fromCharCode(c.codePointAt(0) - 0x1f1e6 + 65)).join('')
  assert.equal(code('Rennes, France'), 'FR')
  assert.equal(code('Anaheim, CA, USA'), 'US')
  assert.equal(code('Sydney, Australia; Atlanta, GA, USA; Paris, France'), 'AU')
  assert.equal(code('San Diego Convention Center, USA; Mexico City, Mexico'), 'US')
  assert.equal(code('San José, Costa Rica'), 'CR')
  assert.equal(L.flagOf('Virtual'), '🌐')
  assert.equal(L.flagOf(''), '')
})
test('members are listed by role, with Alumni after those whose role is not set', () => {
  const ms = [['A', 'Alumni'], ['B', ''], ['C', 'PhD'], ['D', 'Professor'], ['E', 'MS']].map(([name, role]) => ({ id: name, name, role }))
  assert.deepEqual(L.sortMembers(ms).map((m) => m.name), ['D', 'C', 'E', 'B', 'A'])
})
test('a Timeline group lists papers by status, then by the date that comes next', () => {
  const P = (title, status, more = {}) => ({ id: title, title, group: '', members: [], status, start: '', target: null, history: [], note: '', links: [], ...more })
  const T = (deadline, noti = '') => ({ confId: 'x', label: 'X', deadline, noti })
  const next = { won1: '2027-08-11', won2: '2027-02-16', wonDone: '' }
  const ps = [
    P('won1', 'accepted'), P('lostOld', 'rejected', { history: [{ label: 'X', deadline: '', result: 'rejected', date: '2026-03-01' }] }),
    P('idea', 'research', { start: '2026-06-01' }), P('waitLate', 'submitted', { target: T('2026-11-05', '2027-01-28') }),
    P('draftLate', 'writing', { target: T('2027-01-19') }), P('wonDone', 'accepted'), P('draftNoDate', 'writing', { target: T('') }),
    P('waitSoon', 'submitted', { target: T('2026-10-08', '2026-12-21') }), P('won2', 'accepted'),
    P('lostNew', 'rejected', { history: [{ label: 'X', deadline: '', result: 'rejected', date: '2026-11-01' }] }), P('draftSoon', 'writing', { target: T('2027-01-11') }),
  ]
  assert.deepEqual(L.sortTimeline(ps, TODAY, (p) => next[p.title] ?? '').map((p) => p.title),
    ['draftSoon', 'draftLate', 'draftNoDate', 'waitSoon', 'waitLate', 'idea', 'lostNew', 'lostOld', 'won2', 'won1', 'wonDone'])
})
test('each Research board column puts what needs attention first, papers without the date last', () => {
  const P = (title, more = {}) => ({ id: title, title, group: '', members: [], status: 'writing', start: '', target: null, history: [], note: '', links: [], ...more })
  const T = (deadline, noti = '') => ({ confId: 'x', label: 'X', deadline, noti })
  const order = (ps, s) => L.sortBoard(ps, s, TODAY).map((p) => p.title)
  assert.deepEqual(order([P('b', { start: '2026-05-01' }), P('a', { start: '' }), P('c', { start: '2026-01-01' })], 'research'), ['c', 'b', 'a'])
  assert.deepEqual(order([P('late', { target: T('2027-05-01') }), P('none'), P('soon', { target: T('2027-01-10') })], 'writing'), ['soon', 'late', 'none'])
  assert.deepEqual(order([P('b', { target: T('2026-10-01', '2027-02-01') }), P('a', { target: T('2026-09-01', '2027-01-05') })], 'submitted'), ['a', 'b'])
  // In revision: the revision due on its card counts, not the later result
  const rev = P('rev', { status: 'submitted', target: T('2026-09-01', '2027-03-01'), revision: true, revisionDue: '2026-12-20' })
  assert.deepEqual(order([P('b', { status: 'submitted', target: T('2026-10-01', '2027-01-05') }), rev], 'submitted'), ['rev', 'b'])
  const H = (date) => [{ label: 'X', deadline: '2026-01-01', result: 'rejected', date }]
  assert.deepEqual(order([P('old', { history: H('2025-06-01') }), P('new', { history: H('2026-11-01') }), P('z')], 'rejected'), ['new', 'old', 'z'])
  assert.deepEqual(order([P('b', { start: '2026-01-01' }), P('a', { start: '2026-01-01' })], 'research'), ['a', 'b'])
})
test('a conference is stored under its acronym in lower case, other characters a hyphen', () => {
  assert.deepEqual(['S&P', 'USENIX Security', 'IFIP-SEC', ' KCC 2027 ', '한국학회'].map(L.idOf), ['snp', 'usenix-security', 'ifip-sec', 'kcc-2027', '한국학회'])
})
test('a reading is shown as of the day it was read, and a page that says AoE gives its rounds that zone', () => {
  const readings = { updatedAt: TODAY, confs: { x: [{ year: 2027, url: 'https://x.org', checkedAt: '2026-12-10', evidence: ['Submission deadline: March 1, 2027 (AoE)'], rounds: [R('2027-03-01')] }] } }
  const [row] = rows([], L.fromReadings(readings)).filter((r) => r.year === 2027)
  assert.equal(row.status, 'auto')
  assert.equal(row.checkedAt, '2026-12-10')
  assert.equal(row.tz, 'AoE')
  // "AoE" only as a word: a page that merely contains the letters does not count
  const other = { ...readings, confs: { x: [{ ...readings.confs.x[0], evidence: ['Paoe workshop: March 1, 2027'] }] } }
  assert.equal(rows([], L.fromReadings(other)).find((r) => r.year === 2027).tz, '')
  // Nothing read yet: no collected rows, and nothing fails
  assert.deepEqual(L.fromReadings(null), { site: {} })
})
test('a side track added by hand reads Not tracked, whatever it is stored as', () => {
  assert.deepEqual([{ status: 'verified', added: true }, { status: 'verified' }, { status: 'estimated' }].map(L.statusLabel), ['Not tracked', 'Verified', 'Estimated'])
})

// ---------- backup files ----------
test('topics come in the order the lab listed them, then those only a paper names', () => {
  const papers = ['Zeta', 'Beta', '', 'Alpha', 'Beta'].map((group, i) => ({ id: String(i), group }))
  assert.deepEqual(L.topicsOf({ papers, topics: [] }), ['Alpha', 'Beta', 'Zeta'])
  assert.deepEqual(L.topicsOf({ papers, topics: [{ id: 'list', names: ['Zeta', 'Empty', 'Alpha'] }] }), ['Zeta', 'Empty', 'Alpha', 'Beta'])
})
test('a backup of every kind of item is read back as it was', () => {
  const full = {
    conferences: [{ ...conf }], deadlines: [D('2027-03-01', { time: '23:59', tz: 'AoE', added: true })],
    papers: [{ ...paper({ confId: 'x', label: 'X', deadline: '2027-03-01', noti: '', year: 2027, track: '', seq: 1, of: 1 }), history: [{ label: 'X', deadline: '2026-03-01', result: 'rejected', date: '2026-05-01' }], links: ['https://x.org'] }],
    members: [{ id: 'm', name: 'Kim', role: 'PhD' }, { id: 'n', name: 'Lee', role: '' }], log: [{ id: 'l', at: '2026-12-01T00:00:00Z', by: 'Kim', text: 'Added X' }],
    topics: [{ id: 'list', names: ['Systems', 'Security'] }],
  }
  assert.deepEqual(L.readBackup(JSON.parse(JSON.stringify(full))), full)
})
test('a backup with only some of the lists is read, and missing optional fields get their empty value', () => {
  const d = L.readBackup({ conferences: [{ id: 'y', acronym: 'Y' }] })
  assert.deepEqual(d.conferences, [{ id: 'y', acronym: 'Y', name: '', area: '', kiise: '', bk: null, blind: '', owner: '' }])
  assert.deepEqual([d.deadlines, d.papers, d.members, d.log, d.topics], [[], [], [], [], []])
})
test('a file of another shape is refused, with the first thing that is wrong', () => {
  const refuse = (raw, why) => assert.throws(() => L.readBackup(raw), (e) => e.message.includes(why), JSON.stringify(raw).slice(0, 60))
  refuse([1, 2], 'not a backup file')
  refuse({ hello: 1 }, 'not a backup file')
  refuse({ conferences: [{ id: 'y' }] }, 'conferences, item 1: no acronym')
  refuse({ conferences: [conf, null] }, 'conferences, item 2: not an item')
  refuse({ conferences: [conf, conf] }, 'used twice')
  refuse({ conferences: [], deadlines: 'none' }, 'deadlines is not a list')
  refuse({ deadlines: [{ ...D('2027-03-01'), year: '2027' }] }, 'year is not a number')
  refuse({ deadlines: [D('03/01/2027')] }, 'is not a date')
  refuse({ deadlines: [{ ...D('2027-03-01'), status: 'done' }] }, 'status is "done"')
  refuse({ papers: [{ ...paper(null), members: 'Kim' }] }, 'members is not a list of names')
  refuse({ papers: [{ ...paper('X') }] }, 'target is not an item')
  refuse({ members: [{ id: 'm', name: 'Kim', role: 'Boss' }] }, 'role is "Boss"')
})

// ---------- the repository's own collected data ----------
test('the collected data in this repository builds into rows with one name each', () => {
  const read = (f) => JSON.parse(fs.readFileSync(`public/data/${f}`, 'utf8'))
  const auto = L.fromReadings(read('site-readings.json'))
  const confs = Object.keys(auto.site).map((id) => ({ ...conf, id, acronym: id.toUpperCase() }))
  const list = L.buildRows(confs, [], auto, new Date().toISOString().slice(0, 10))
  assert.ok(list.length > confs.length / 2)
  assert.equal(new Set(list.map((r) => r.key)).size, list.length)
  for (const r of list) assert.ok(r.seq >= 1 && r.seq <= r.of, r.key)
})

let failed = 0
for (const [name, fn] of cases) {
  try { fn() } catch (e) { failed++; console.log(`FAIL ${name}\n     ${String(e.message).split('\n').slice(0, 12).join('\n     ')}`) }
}
fs.rmSync(path.dirname(out), { recursive: true, force: true })
console.log(`${cases.length - failed} of ${cases.length} scenarios pass`)
process.exit(failed ? 1 : 0)
