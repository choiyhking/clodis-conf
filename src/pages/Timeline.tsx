import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { MONTHS, PAPER_STATUS, countdown, fmt, fmtShort, fromMs, nextStepOf, paperOwnDates, paperStatusLabel, resultDueOf, rowLabel, sortMembers, toMs } from '../logic'
import { useStore } from '../store'
import type { Paper, PaperStatus, Row } from '../types'
import { ConfDrawer, Icon, PaperModal } from '../ui'

const LANE_H = 22
const MAX_LANES = 6

/** Twelve months on one screen: key deadlines on top, one bar per paper running to its target deadline. */
export default function Timeline() {
  const { data, rows, today } = useStore()
  const [offset, setOffset] = useState(0)
  const [by, setBy] = useState<'person' | 'topic'>('person')
  const [paper, setPaper] = useState<Paper | null>(null)
  const [open, setOpen] = useState<Row | null>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  // The month row sticks right under the controls, whose height changes when they wrap.
  const barRef = useRef<HTMLDivElement>(null)
  const [barH, setBarH] = useState(56)
  useEffect(() => {
    const el = barRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBarH(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const [width, setWidth] = useState(900)
  useEffect(() => {
    const el = trackRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // window: 2 months back, 10 ahead
  const months = useMemo(() => {
    const t = new Date(today + 'T00:00:00Z')
    const base = t.getUTCFullYear() * 12 + t.getUTCMonth() - 2 + offset
    return Array.from({ length: 12 }, (_, i) => {
      const y = Math.floor((base + i) / 12), m = (base + i) % 12
      return { y, m, start: fromMs(Date.UTC(y, m, 1)), end: fromMs(Date.UTC(y, m + 1, 1)) }
    })
  }, [today, offset])
  const start = months[0].start, end = months[11].end
  const span = toMs(end) - toMs(start)
  const x = (d: string) => Math.max(0, Math.min(100, ((toMs(d) - toMs(start)) / span) * 100))
  const inWin = (d: string) => d >= start && d < end

  const [only, setOnly] = useState<PaperStatus | ''>('')
  const papers = data.papers.filter((p) => !only || p.status === only)
  const targeted = new Set(papers.filter((p) => p.target).map((p) => `${p.target!.confId}|${p.target!.deadline}`))

  // Deadline markers, packed into as few lanes as fit without overlapping labels.
  const keys = useMemo(() => {
    const list = rows.filter((r) => inWin(r.deadline) && targeted.has(`${r.confId}|${r.deadline}`))
    const laneEnd: number[] = []
    return list.map((r) => {
      const left = (x(r.deadline) / 100) * width
      const w = rowLabel(r).length * 6.4 + 54
      let lane = laneEnd.findIndex((e) => e < left - 6)
      if (lane < 0) lane = laneEnd.length < MAX_LANES ? laneEnd.length : laneEnd.indexOf(Math.min(...laneEnd))
      laneEnd[lane] = left + w
      return { r, lane, isTarget: targeted.has(`${r.confId}|${r.deadline}`) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, start, end, width, data.papers])
  const lanes = Math.max(1, ...keys.map((k) => k.lane + 1))

  /** When the conference a paper targets starts, from the conference's own dates. */
  const confStart = (p: Paper) => {
    const t = p.target
    if (!t) return ''
    const y = Number(t.label.match(/20\d\d/)?.[0])
    return (rows.find((r) => r.confId === t.confId && r.deadline === t.deadline) ?? rows.find((r) => r.confId === t.confId && r.year === y))?.event ?? ''
  }
  const rowOf = (p: Paper) => (p.target ? rows.find((r) => r.confId === p.target!.confId && r.deadline === p.target!.deadline) : undefined)
  /** What is left once a paper is accepted: camera-ready and the like, then the conference itself. */
  const afterOf = (p: Paper) => {
    if (p.status !== 'accepted' || !p.target) return []
    const ev = confStart(p)
    return [...paperOwnDates(p), ...(ev ? [{ label: 'Conference', date: ev }] : [])].filter((a) => a.date).sort((a, b) => a.date.localeCompare(b.date))
  }
  /** The day the result of the current attempt arrived, when it differs from the notification date (an early reject, a decision on a revision). */
  const decidedOn = (p: Paper) => {
    const t = p.target
    if (!t || (p.status !== 'accepted' && p.status !== 'rejected')) return t?.noti ?? ''
    const h = p.history.find((x) => x.label === t.label && x.deadline === t.deadline)
    return h?.date && h.date > t.deadline ? h.date : t.noti
  }
  const visible = (p: Paper) => {
    const last = [p.target?.noti, resultDueOf(p), p.target?.deadline, ...afterOf(p).map((a) => a.date), ...p.history.map((h) => h.date)].filter(Boolean).sort().pop() || today
    return p.status === 'research' || p.status === 'writing' || p.status === 'submitted' || last >= start
  }
  // Groups fold; what a viewer folds or opens is remembered in their own browser.
  // The professor is on nearly every paper, and each of those is already listed under a student. So the
  // professor's group lists only the papers no one else is on.
  const profs = new Set(data.members.filter((m) => m.role === 'Professor').map((m) => m.name))
  const mineOnly = (p: Paper) => p.members.every((n) => profs.has(n))
  const [fold, setFold] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('labconf:tl-fold') || '{}') } catch { return {} }
  })
  const toggle = (key: string, now: boolean) => setFold((p) => {
    const next = { ...p, [key]: !now }
    try { localStorage.setItem('labconf:tl-fold', JSON.stringify(next)) } catch { /* private window: not remembered */ }
    return next
  })
  const groups: { key: string; head: ReactNode; papers: Paper[]; folded?: boolean }[] =
    by === 'person'
      ? sortMembers(data.members).map((m) => ({
          key: m.id,
          head: <><b>{m.name}</b> {m.role && <span className="tag">{m.role}</span>}</>,
          papers: papers.filter((p) => p.members.includes(m.name) && visible(p) && (m.role !== 'Professor' || mineOnly(p))),
        }))
      : [...new Set(papers.map((p) => p.group || 'No topic'))].map((g) => ({
          key: g,
          head: <b>{g}</b>,
          papers: papers.filter((p) => (p.group || 'No topic') === g && visible(p)),
        }))

  const Grid = () => <>{months.slice(1).map((m) => <i key={m.start} className="gl" style={{ left: `${x(m.start)}%` }} />)}</>

  /** What the row used to print under the title; now a tooltip, since the bar already shows it. */
  const tip = (p: Paper) => {
    const t = p.target
    if (!t) return `${p.title}: no target yet`
    if (p.status === 'submitted') {
      const next = nextStepOf(p, rowOf(p), today)
      const due = resultDueOf(p)
      return `${p.title}: ${p.revision ? 'in revision' : 'under review'} at ${t.label}${next ? `, ${next.label.toLowerCase()} ${fmt(next.date)}` : ''}, result ${due ? fmt(due) : 'TBD'}`
    }
    if (p.status === 'accepted') return `${p.title}: accepted at ${t.label}`
    if (p.status === 'rejected') return `${p.title}: rejected at ${t.label}`
    return `${p.title}: ${t.label}, due ${fmt(t.deadline)} (${countdown(t.deadline, today)})`
  }

  const bar = (p: Paper) => {
    const t = p.target
    const working = p.status === 'research' || p.status === 'writing'
    // The venue is always written inside its bar. Whether it fits is judged on the bar's real length, not on
    // the part the window happens to show, so moving the window never changes what a bar says. A bar too short
    // for "EDBT R2/3" says "EDBT"; one too short even for that says nothing (the tooltip still does).
    const inBar = (a: string, b: string, label: string) => {
      const px = ((toMs(b) - toMs(a)) / span) * width
      const room = (text: string) => px > text.length * 6.2 + 16
      const short = label.replace(/\s+(20\d\d|R?\d+\/\d+).*$/, '')
      return room(label) ? label : room(short) ? short : ''
    }

    // Earlier attempts, oldest first. Each one runs from where the previous ended to its own submission,
    // then waits for its result; the current attempt only starts once the last result came back. (The
    // current target's own history entry, written when it is decided, is drawn as the current bar.)
    const prior = p.history
      .filter((h) => !(t && h.label === t.label && h.deadline === t.deadline) && !(t && h.deadline >= t.deadline))
      .sort((a, b) => a.deadline.localeCompare(b.deadline))
    // A recorded start later than the first submission can't be right; assume work began a few months before it.
    const firstTry = prior[0] ? fromMs(toMs(prior[0].deadline) - 120 * 86400000) : ''
    let cursor = p.start && (!firstTry || p.start < firstTry) ? p.start : firstTry || start
    const tries = prior.map((h) => {
      const seg = { h, from: cursor, wait: h.deadline > cursor ? h.deadline : cursor, back: h.date > h.deadline ? h.date : h.deadline }
      cursor = seg.back
      return seg
    })

    const from = cursor > start ? cursor : start
    const to = t?.deadline ?? today
    const show = to > start && from < end && from < to
    const w = x(to) - x(from)
    // End of the review. Still under review: when this paper expects its result (the conference's notification
    // unless the paper has its own date). Decided: the day the result really came.
    const back = p.status === 'submitted' ? resultDueOf(p) : decidedOn(p)
    const revising = p.status === 'submitted' && !!p.revision
    // The revision runs from the day the authors gave (else the notification date) to its deadline. Without a deadline there is no bar, only the colour.
    const revDue = revising && t && p.revisionDue && p.revisionDue > t.deadline && p.revisionDue < back ? p.revisionDue : ''
    const revA = revising && t ? [p.revisionOn ?? '', t.noti].find((d) => d > t.deadline && d < (revDue || back)) ?? '' : ''
    const reviewing = t && !working && back && back > t.deadline && back > start && t.deadline < end
    // Under review with no result date known (a journal, a notification not announced): waiting runs up to today.
    const openWait = p.status === 'submitted' && !!t && !back && today > t.deadline && today > start && t.deadline < end
    // While a paper is being written, only the time already spent is filled in; the stretch from today to the
    // deadline is drawn as an outline, so the bar reads as "this far, this much to go".
    const split = working && !!t && today > from && today < to
    const restW = x(to) - x(today)
    return (
      <>
        {tries.map(({ h, from: f, wait, back }, i) => {
          const a = f > start ? f : start
          const wide = x(h.deadline) - x(a)
          return (
            <span key={i}>
              {h.deadline > start && a < end && a < h.deadline && (
                <div className={`bar try res-${h.result}`} style={{ left: `${x(a)}%`, width: `${wide}%` }} title={`Earlier attempt: ${h.label}, submitted ${fmt(h.deadline)}`}>
                  {inBar(f, h.deadline, h.label) && <span>{inBar(f, h.deadline, h.label)}</span>}
                </div>
              )}
              {back > wait && back > start && wait < end && <div className="rev" style={{ left: `${x(wait)}%`, width: `${x(back) - x(wait)}%` }} title={`${h.label}: under review until ${fmt(back)}`} />}
              {inWin(back) && (
                <i className={`result res-${h.result}`} style={{ left: `${x(back)}%` }} title={`${h.result === 'accepted' ? 'Accepted' : h.result === 'rejected' ? 'Rejected' : 'Withdrawn'} at ${h.label} · ${fmt(back)}`}>
                  {h.result === 'accepted' ? '✓' : '✕'}
                </i>
              )}
            </span>
          )
        })}
        {show && !split && (
          <div className={`bar ps-${p.status}` + (t ? '' : ' open') + (revising ? ' revising' : '')} style={{ left: `${x(from)}%`, width: `${w}%` }}>
          </div>
        )}
        {show && split && (
          <>
            <div className={`bar sofar ps-${p.status}`} style={{ left: `${x(from)}%`, width: `${x(today) - x(from)}%` }} />
            <div className="todo" style={{ left: `${x(today)}%`, width: `${restW}%` }} title={`${countdown(to, today)} until ${t!.label}`}>
            </div>
          </>
        )}
        {reviewing && (
          <>
            {/* In revision the whole row is in the revision colour: waiting is hatched, the revision itself is a bar of its own. */}
            <div className={'rev' + (revising ? ' revising' : '')} style={{ left: `${x(t.deadline)}%`, width: `${x(revA || back) - x(t.deadline)}%` }} title={`Under review until ${fmt(revA || back)}`} />
            {revising && revDue && (
              <div className="bar ps-submitted revising" style={{ left: `${x(revA || t.deadline)}%`, width: `${x(revDue) - x(revA || t.deadline)}%` }} title={`Revising: revision due ${fmt(revDue)}`}>
                {inBar(revA || t.deadline, revDue, 'Revision') && <span>Revision</span>}
              </div>
            )}
            {revising && (revA || revDue) && <div className="rev revising" style={{ left: `${x(revDue || revA)}%`, width: `${x(back) - x(revDue || revA)}%` }} title={`${revDue ? 'Revision in' : 'In revision'}: result ${fmt(back)}`} />}
          </>
        )}
        {openWait && <div className={'rev' + (revising ? ' revising' : '')} style={{ left: `${x(t!.deadline)}%`, width: `${x(today) - x(t!.deadline)}%` }} title="Under review. The result date is not known yet" />}
        {(() => {
          // After acceptance: a line from the result to the last date left, with a dot for each one.
          if (p.status !== 'accepted') return null
          const pts = afterOf(p)
          const a0 = back || t?.deadline || ''
          const z = pts.length ? pts[pts.length - 1].date : ''
          if (!z || !a0 || z <= a0 || z < start || a0 >= end) return null
          return (
            <>
              <div className="aft" style={{ left: `${x(a0)}%`, width: `${x(z) - x(a0)}%` }} />
              {pts.filter((a) => inWin(a.date)).map((a, i) => (
                <i key={i} className={'aft-dot' + (a.date < today ? ' past' : '')} style={{ left: `${x(a.date)}%` }} title={`${a.label} · ${fmt(a.date)}`}><span>{a.label}</span></i>
              ))}
            </>
          )
        })()}
        {t && !working && back && inWin(back) && (
          <i className={`result ps-${p.status}` + (revising ? ' revising' : '')} style={{ left: `${x(back)}%` }} title={`${revising ? 'In revision' : paperStatusLabel(p.status)} · ${t.label} · ${fmt(back)}`}>
            {p.status === 'accepted' ? '✓' : p.status === 'rejected' ? '✕' : ''}
          </i>
        )}
        {(() => {
          // The venue of the current attempt is written once, to the right of where the row ends, in the row's
          // colour. Earlier attempts keep their names inside their bars.
          if (!t) return null
          const pts = afterOf(p)
          const last = pts.length ? pts[pts.length - 1].date : ''
          const endAt = working ? to : [last, back, t.deadline, openWait ? today : ''].filter(Boolean).sort().pop()!
          if (!inWin(endAt)) return null
          return <span className={`bar-out end-name ps-${p.status}` + (revising ? ' revising' : '')} style={{ left: `calc(${x(endAt)}% + ${working || (openWait && endAt === today) ? 8 : 16}px)` }}>{t.label}</span>
        })()}
      </>
    )
  }

  return (
    <section style={{ ['--tl-top' as string]: `${barH}px` }}>
      <header className="page-head">
        <div>
          <h1>Timeline</h1>
        </div>
      </header>

      <div className="filters tl-filters" ref={barRef}>
        <div className="seg">
          <button onClick={() => setOffset(offset - 3)} aria-label="Earlier"><Icon name="left" size={14} /></button>
          <button onClick={() => setOffset(0)}>Today</button>
          <button onClick={() => setOffset(offset + 3)} aria-label="Later"><Icon name="right" size={14} /></button>
        </div>
        <b className="range">{MONTHS[months[0].m]} {months[0].y} – {MONTHS[months[11].m]} {months[11].y}</b>
        <div className="seg">
          <button className={by === 'person' ? 'on' : ''} onClick={() => setBy('person')}>By person</button>
          <button className={by === 'topic' ? 'on' : ''} onClick={() => setBy('topic')}>By topic</button>
        </div>
        <select value={only} onChange={(e) => setOnly(e.target.value as PaperStatus | '')} aria-label="Status">
          <option value="">All papers</option>
          {PAPER_STATUS.map((s) => <option key={s.key} value={s.key}>{s.label} only</option>)}
        </select>
        <span className="grow" />
        <span className="legend">
          <i className="lg ps-research" /> Researching <i className="lg ps-writing" /> Writing <i className="lg todo" /> Remaining <i className="lg rev" /> Under review <i className="lg rev revising" /> In revision <i className="lg ps-accepted" /> Accepted <i className="lg ps-rejected" /> Rejected <i className="lg try" /> Earlier attempt
        </span>
      </div>

      <div className="card tl">
        <div className="tl-inner">
          <div className="tl-row tl-head">
            <div className="tl-left" />
            <div className="tl-track" ref={trackRef}>
              {months.map((m, i) => (
                <div key={m.start} className={'mon' + (today >= m.start && today < m.end ? ' now' : '')} style={{ left: `${x(m.start)}%`, width: `${(i === 11 ? 100 : x(months[i + 1].start)) - x(m.start)}%` }}>
                  {MONTHS[m.m]}{(i === 0 || m.m === 0) && <small> {m.y}</small>}
                </div>
              ))}
            </div>
          </div>

          <div className="tl-row tl-keys">
            <div className="tl-left"><b>Deadlines</b><small className="muted">Conferences we are targeting</small></div>
            <div className="tl-track" style={{ height: lanes * LANE_H + 14 }}>
              <Grid />
              {keys.map(({ r, lane, isTarget }) => (
                <button key={r.id} className={`key st-${r.status}` + (isTarget ? ' target' : '')} style={{ left: `${x(r.deadline)}%`, top: 7 + lane * LANE_H }}
                  onClick={() => setOpen(r)} title={`${rowLabel(r)} · ${fmt(r.deadline)}${r.status === 'estimated' ? ' (estimated)' : ''}`}>
                  <i /><span>{rowLabel(r)}{r.status === 'estimated' && <sup title="Date not announced yet">?</sup>}</span><small>{Number(r.deadline.slice(8))}</small>
                </button>
              ))}
              {keys.length === 0 && <span className="tl-empty muted">Target a deadline from a paper to see it here.</span>}
            </div>
          </div>

          {groups.map((g) => {
            const shut = fold[g.key] ?? !!g.folded
            return (
            <div className={'tl-group' + (shut ? ' shut' : '')} key={g.key}>
              <div className="tl-row tl-ghead" role="button" tabIndex={0} aria-expanded={!shut} title={shut ? 'Show papers' : 'Hide papers'}
                onClick={() => toggle(g.key, shut)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle(g.key, shut))}>
                <div className="tl-left"><span className="tl-chev"><Icon name="right" size={13} /></span>{g.head}{shut && <small className="muted tl-count">{g.papers.length} {g.papers.length === 1 ? 'paper' : 'papers'}</small>}</div>
                <div className="tl-track"><Grid /></div>
              </div>
              {!shut && g.papers.map((p) => (
                <div className="tl-row tl-paper" key={p.id} title={tip(p)} onClick={() => setPaper(p)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setPaper(p)}>
                  <div className="tl-left">
                    <span className="p-title">{p.title}</span>
                    {by === 'topic' && <small className="muted">{p.members.join(', ')}</small>}
                  </div>
                  <div className="tl-track"><Grid />{bar(p)}</div>
                </div>
              ))}
              {!shut && g.papers.length === 0 && (
                <div className="tl-row tl-paper idle">
                  <div className="tl-left"><small className="muted">No active paper</small></div>
                  <div className="tl-track"><Grid /></div>
                </div>
              )}
            </div>
            )
          })}

          {inWin(today) && (
            <div className="tl-today" aria-hidden>
              <div style={{ left: `${x(today)}%` }}><span>Today</span></div>
            </div>
          )}
        </div>
      </div>

      {paper && <PaperModal paper={paper} isNew={!data.papers.some((p) => p.id === paper.id)} onClose={() => setPaper(null)} />}
      {open && <ConfDrawer row={open} onClose={() => setOpen(null)} />}
    </section>
  )
}
