import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { MONTHS, PAPER_STATUS, diffDays, fromMs, isDate, nextStepOf, paperOwnDates, resultDueOf, rowLabel, rowOfTarget, sortMembers, sortTimeline, toMs } from '../logic'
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

  // Besides the buttons, the window moves a month at a time with the arrow keys, with a sideways scroll
  // (a trackpad, or Shift and the wheel) and by dragging the chart.
  const cardRef = useRef<HTMLDivElement>(null)
  const dragged = useRef(false)
  const busy = !!paper || !!open
  useEffect(() => {
    if (busy) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest('input, select, textarea, .overlay, .drawer')) return
      e.preventDefault()
      setOffset((o) => o + (e.key === 'ArrowRight' ? 1 : -1))
    }
    window.addEventListener('keydown', key)
    const el = cardRef.current
    if (!el) return () => window.removeEventListener('keydown', key)
    let acc = 0
    const wheel = (e: WheelEvent) => {
      const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX
      if (!dx || (!e.shiftKey && Math.abs(e.deltaX) <= Math.abs(e.deltaY))) return // an up-down scroll stays the page's
      e.preventDefault()
      acc += dx
      const n = Math.trunc(acc / 90)
      if (n) { acc -= n * 90; setOffset((o) => o + n) }
    }
    let from: number | null = null
    const down = (e: PointerEvent) => { if (e.button === 0 && e.pointerType === 'mouse') { from = e.clientX; dragged.current = false } }
    const move = (e: PointerEvent) => {
      if (from === null) return
      const step = Math.max(40, (trackRef.current?.clientWidth ?? 900) / 12) // one month's width on screen
      const n = Math.trunc((from - e.clientX) / step)
      if (n) { from -= n * step; dragged.current = true; el.classList.add('dragging'); setOffset((o) => o + n) }
    }
    const up = () => { from = null; el.classList.remove('dragging') }
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('keydown', key)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [busy])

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
  // The note after a venue's name ("submission in 3d"): on unless it was switched off, and remembered
  const [daysLeft, setDaysLeft] = useState(() => {
    try { return localStorage.getItem('labconf:tl-days') !== '0' } catch { return true }
  })
  const toggleDays = () => {
    setDaysLeft(!daysLeft)
    try { localStorage.setItem('labconf:tl-days', daysLeft ? '0' : '1') } catch { /* private window: not remembered */ }
  }
  const papers = data.papers.filter((p) => !only || p.status === only)
  const aimed = new Set(papers.map((p) => rowOfTarget(p.target, rows)))
  const targeted = (r: Row) => aimed.has(r)

  // Deadline markers, packed into as few lanes as fit without overlapping labels.
  const keys = useMemo(() => {
    const list = rows.filter((r) => inWin(r.deadline) && targeted(r))
    const laneEnd: number[] = []
    return list.map((r) => {
      const left = (x(r.deadline) / 100) * width
      const w = rowLabel(r).length * 6.4 + 54
      let lane = laneEnd.findIndex((e) => e < left - 6)
      if (lane < 0) lane = laneEnd.length < MAX_LANES ? laneEnd.length : laneEnd.indexOf(Math.min(...laneEnd))
      laneEnd[lane] = left + w
      return { r, lane, isTarget: true }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, start, end, width, data.papers, only])
  const lanes = Math.max(1, ...keys.map((k) => k.lane + 1))

  /** When the conference a paper targets starts, from the conference's own dates. */
  const confStart = (p: Paper) => {
    const t = p.target
    if (!t) return ''
    return (rowOfTarget(t, rows) ?? rows.find((r) => r.confId === t.confId && r.year === t.year))?.event ?? ''
  }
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
  // Every paper is listed, decided ones included, whatever months are on screen: moving left or right never
  // changes the list. (The status picker above still narrows it.)
  const visible = (_: Paper) => true
  // Groups fold; what a viewer folds or opens is remembered in their own browser.
  // The professor is on nearly every paper, and each of those is already listed under a student. So the
  // professor's group lists only the papers no one else is on.
  // "No one else" means no one else who is on the member list now: a name left on a paper by someone who has
  // since been removed does not take it away from the professor, or the paper would be listed nowhere.
  const others = new Set(data.members.filter((m) => m.role !== 'Professor').map((m) => m.name))
  const mineOnly = (p: Paper) => !p.members.some((n) => others.has(n))
  const listed = new Set(data.members.map((m) => m.name))
  const [fold, setFold] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('labconf:tl-fold') || '{}') } catch { return {} }
  })
  const toggle = (key: string, now: boolean) => setFold((p) => {
    const next = { ...p, [key]: !now }
    try { localStorage.setItem('labconf:tl-fold', JSON.stringify(next)) } catch { /* private window: not remembered */ }
    return next
  })
  // Within a person or a topic: by status, then by the date that comes next (see sortTimeline).
  const sorted = sortTimeline(papers, today, (p) => afterOf(p).find((x) => x.date >= today)?.date ?? '')
  const allGroups: { key: string; head: ReactNode; papers: Paper[]; folded?: boolean }[] =
    by === 'person'
      ? [
          ...sortMembers(data.members).map((m) => ({
            key: m.id,
            head: <><b>{m.name}</b> <span className="tag">{m.role || 'Unassigned'}</span></>,
            papers: sorted.filter((p) => p.members.includes(m.name) && visible(p) && (m.role !== 'Professor' || mineOnly(p))),
          })),
          // A paper nobody on the list is on belongs under no name; it is still a paper, and is listed last.
          ...(sorted.some((p) => visible(p) && !p.members.some((n) => listed.has(n)))
            ? [{ key: '-nobody', head: <b>Nobody yet</b>, papers: sorted.filter((p) => visible(p) && !p.members.some((n) => listed.has(n))) }]
            : []),
        ]
      : [...new Set(sorted.map((p) => p.group || 'No topic'))].map((g) => ({
          key: g,
          head: <b>{g}</b>,
          papers: sorted.filter((p) => (p.group || 'No topic') === g && visible(p)),
        }))

  // With a status picked, only the people (or topics) that have such a paper are listed.
  const groups = only ? allGroups.filter((g) => g.papers.length > 0) : allGroups

  const Grid = () => <>{months.slice(1).map((m) => <i key={m.start} className="gl" style={{ left: `${x(m.start)}%` }} />)}</>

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
    // No venue yet, or a venue with no deadline given (a journal): the work so far runs up to today
    const to = t?.deadline || today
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
                <div className={`bar try res-${h.result}`} style={{ left: `${x(a)}%`, width: `${wide}%` }}>
                  {inBar(f, h.deadline, h.label) && <span>{inBar(f, h.deadline, h.label)}</span>}
                </div>
              )}
              {back > wait && back > start && wait < end && <div className="rev" style={{ left: `${x(wait)}%`, width: `${x(back) - x(wait)}%` }} />}
              {inWin(back) && (
                <i className={`result res-${h.result}`} style={{ left: `${x(back)}%` }}>
                  {h.result === 'accepted' ? '✓' : '✕'}
                </i>
              )}
            </span>
          )
        })}
        {show && !split && (
          <div className={`bar ps-${p.status}` + (t ? '' : ' open') + (to <= today ? ' sofar' : '')} style={{ left: `${x(from)}%`, width: `${w}%` }}>
          </div>
        )}
        {show && split && (
          <>
            <div className={`bar sofar ps-${p.status}`} style={{ left: `${x(from)}%`, width: `${x(today) - x(from)}%` }} />
            <div className="todo" style={{ left: `${x(today)}%`, width: `${restW}%` }}>
            </div>
          </>
        )}
        {reviewing && (
          <>
            {/* Until the revision was asked for, the paper was simply under review: only from then on is it in the
                revision colour, the revision itself a bar of its own and the wait after it hatched. Without either
                date there is no telling when it began, so the whole wait takes the revision colour. */}
            <div className={'rev' + (revising && !revA && !revDue ? ' revising' : '')} style={{ left: `${x(t.deadline)}%`, width: `${x(revA || back) - x(t.deadline)}%` }} />
            {revising && revDue && (
              <div className="bar ps-submitted revising" style={{ left: `${x(revA || t.deadline)}%`, width: `${x(revDue) - x(revA || t.deadline)}%` }}>
                {inBar(revA || t.deadline, revDue, 'Revision') && <span>Revision</span>}
              </div>
            )}
            {revising && (revA || revDue) && <div className="rev revising" style={{ left: `${x(revDue || revA)}%`, width: `${x(back) - x(revDue || revA)}%` }} />}
          </>
        )}
        {openWait && <div className={'rev' + (revising ? ' revising' : '')} style={{ left: `${x(t!.deadline)}%`, width: `${x(today) - x(t!.deadline)}%` }} />}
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
              {(() => {
                // Dates close together would write their names over each other: a name that would run into the
                // one before it on the same side goes under the line instead, and back above when there is room.
                const edge = { up: -1e9, down: -1e9 } // where the last name on each side ends, in pixels
                return pts.filter((a) => inWin(a.date)).map((a, i) => {
                  const mid = (x(a.date) / 100) * width, half = a.label.length * 3 + 4
                  const side = mid - half >= edge.up ? 'up' : mid - half >= edge.down ? 'down' : edge.up <= edge.down ? 'up' : 'down'
                  // Three or more in a huddle fit on neither side: the name then starts where the last one ended,
                  // a little to the right of its own dot, so the names still read in the order of the dates.
                  const push = Math.max(0, edge[side] + 6 - (mid - half))
                  edge[side] = mid + half + push
                  return <i key={i} className={'aft-dot' + (a.date < today ? ' past' : '') + (side === 'down' ? ' under' : '')} style={{ left: `${x(a.date)}%` }}><span style={push ? { transform: `translateX(calc(-50% + ${Math.round(push)}px))` } : undefined}>{a.label}</span></i>
                })
              })()}
            </>
          )
        })()}
        {t && !working && back && inWin(back) && (
          <i className={`result ps-${p.status}` + (revising ? ' revising' : '')} style={{ left: `${x(back)}%` }}>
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
          // How long until the next date this paper has. Being written: its submission deadline ("deadline passed"
          // once that has gone by with the paper still unsent). Under review: a revision still to hand in comes
          // first, then the notification; a notification day that has gone by with no result entered is "due".
          // A date that is only an estimate carries the "?" it has everywhere else.
          const wait = !daysLeft ? null : (() => {
            const days = (d: string) => (diffDays(d, today) === 0 ? 'today' : `in ${diffDays(d, today)}d`)
            const mark = <sup className="guess">?</sup>
            if (working) {
              if (!isDate(t.deadline)) return <>submission TBD</>
              if (t.deadline < today) return <>deadline passed</>
              return <>submission {days(t.deadline)}{rowOfTarget(t, rows)?.status === 'estimated' && mark}</>
            }
            if (p.status !== 'submitted') return null
            const rev = nextStepOf(p, today)
            if (rev) return <>revision {days(rev.date)}</>
            if (!back) return <>noti TBD</>
            if (back < today) return <>noti due</>
            const row = rowOfTarget(t, rows)
            const guess = !isDate(p.resultDue ?? '') && !!row && (row.status === 'estimated' || !!row.notiEstimated)
            return <>noti {days(back)}{guess && mark}</>
          })()
          return <span className={`bar-out end-name ps-${p.status}` + (revising ? ' revising' : '')} style={{ left: `calc(${x(endAt)}% + ${working || (openWait && endAt === today) ? 8 : 16}px)` }}>{t.label}{wait && <i className="wait"> ({wait})</i>}</span>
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
        <button className={'only-ours' + (daysLeft ? ' on' : '')} onClick={toggleDays} aria-pressed={daysLeft}>
          <i className="switch" /> Days left
        </button>
        <span className="grow" />
        <span className="legend">
          <i className="lg ps-research" /> Researching <i className="lg ps-writing" /> Writing <i className="lg todo" /> Remaining <i className="lg rev" /> Under review <i className="lg rev revising" /> In revision <i className="lg try" /> Previous submission <i className="lg lg-res ps-rejected">✕</i> Rejected <i className="lg lg-res ps-accepted">✓</i> Accepted
        </span>
      </div>

      {/* A drag that moved the chart must not also open what was under the pointer */}
      <div className="card tl" ref={cardRef} onClickCapture={(e) => { if (dragged.current) { dragged.current = false; e.stopPropagation(); e.preventDefault() } }}>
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
            {/* At least as tall as its marks need, and as tall as the row, so the month lines run to the bottom */}
            <div className="tl-track" style={{ minHeight: lanes * LANE_H + 14 }}>
              <Grid />
              {keys.map(({ r, lane, isTarget }) => (
                <button key={r.id} className={`key st-${r.status}` + (isTarget ? ' target' : '')} style={{ left: `${x(r.deadline)}%`, top: 7 + lane * LANE_H }}
                  onClick={() => setOpen(r)}>
                  <i /><span>{rowLabel(r)}{r.status === 'estimated' && <sup>?</sup>}</span>
                </button>
              ))}
            </div>
          </div>

          {groups.length === 0 && (
            <div className="tl-row tl-paper idle">
              <div className="tl-left"><small className="muted">No paper matches</small></div>
              <div className="tl-track"><Grid /></div>
            </div>
          )}
          {groups.map((g) => {
            const shut = fold[g.key] ?? !!g.folded
            return (
            <div className={'tl-group' + (shut ? ' shut' : '')} key={g.key}>
              <div className="tl-row tl-ghead" role="button" tabIndex={0} aria-expanded={!shut}
                onClick={() => toggle(g.key, shut)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle(g.key, shut))}>
                <div className="tl-left"><span className="tl-chev"><Icon name="right" size={13} /></span>{g.head}{shut && <small className="muted tl-count">{g.papers.length} {g.papers.length === 1 ? 'paper' : 'papers'}</small>}</div>
                <div className="tl-track"><Grid /></div>
              </div>
              {!shut && g.papers.map((p) => (
                <div className="tl-row tl-paper" key={p.id} onClick={() => setPaper(p)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setPaper(p)}>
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
