import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { AREAS, areaName, diffDays, isNamed, quotedTerms, rowOfTarget, fmt, rowRound, rowTrack, sortMembers, venueOf } from '../logic'
import { useStore } from '../store'
import type { Paper, Row } from '../types'
import { ConfDrawer, ConfModal, Countdown, Icon, MultiFilter, PaperModal, Place, Rank, StatusBadge, TargetModal, type FilterOption } from '../ui'

// In the menu each option sits under its list's heading, so it does not repeat the list's name
const RANK_OPTIONS: FilterOption[] = [
  { group: 'KIISE', value: 'k:S', label: 'S' },
  { group: 'KIISE', value: 'k:A', label: 'A' },
  { group: 'KIISE', value: 'k:', label: 'Not on the list' },
  ...[4, 3, 2, 1].map((n) => ({ group: 'BK21', value: `b:${n}`, label: `IF ${n}` })),
  { group: 'BK21', value: 'b:', label: 'Not on the list' },
]
/** A chosen rank as its chip above the table reads, where there is no heading: "KIISE S", "Not on BK21 list". */
const rankChip = (v: string) => {
  const o = RANK_OPTIONS.find((x) => x.value === v)!
  return o.value.endsWith(':') ? `Not on ${o.group} list` : `${o.group} ${o.label}`
}
const STATUS_OPTIONS: FilterOption[] = [
  { value: 'verified', label: 'Verified' },
  { value: 'auto', label: 'Auto' },
  { value: 'changed', label: 'Changed' },
  { value: 'estimated', label: 'Estimated' },
  { value: 'added', label: 'Not tracked' },
]
const PAST_DAYS = 365 // "Show past" goes back one year; older rows stay in the data but off the table

export default function Deadlines() {
  const { rows, data, today, guest } = useStore()
  const COLS = guest ? 10 : 12
  const [q, setQ] = useState('')
  // Each filter holds any number of values; an empty list means that filter is off.
  const [area, setArea] = useState<string[]>([])
  const [rank, setRank] = useState<string[]>([])
  const [owner, setOwner] = useState<string[]>([])
  const [status, setStatus] = useState<string[]>([])
  const [past, setPast] = useState(false)
  const [onlyTarget, setOnlyTarget] = useState(false)
  // "/" (or Ctrl+K) jumps to the search box from anywhere on the page, unless something is being typed or a window is open
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey, k = e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey)
      if (!slash && !k) return
      if (document.querySelector('.overlay, .drawer-wrap')) return
      if (slash && (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return
      e.preventDefault()
      searchRef.current?.focus()
      searchRef.current?.select()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])
  const [open, setOpen] = useState<Row | null>(null)
  const [addConf, setAddConf] = useState(false)
  const [paper, setPaper] = useState<Paper | null>(null)
  const [pick, setPick] = useState<Row | null>(null)
  // The list behind a "+2" chip. It floats over the page (table cells clip their contents), anchored under the chip.
  const [more, setMore] = useState<{ papers: Paper[]; x: number; y: number } | null>(null)
  useEffect(() => {
    if (!more) return
    const close = () => setMore(null)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [more])

  // Papers being written for, or under review at, each deadline.
  const targets = useMemo(() => {
    const m = new Map<string, Paper[]>()
    for (const p of data.papers) {
      if (!p.target || (p.status !== 'writing' && p.status !== 'submitted')) continue
      const k = rowOfTarget(p.target, rows)?.key
      if (k) m.set(k, [...(m.get(k) ?? []), p])
    }
    return m
  }, [data.papers, rows])
  const areas = useMemo(() => [...new Set(data.conferences.map((c) => c.area).filter(Boolean))].sort(), [data.conferences])

  const kiise = rank.filter((v) => v.startsWith('k:')), bk = rank.filter((v) => v.startsWith('b:'))
  // In quotes, the search is for acronyms and nothing else: "sec" is SEC alone, not every name with "Security" in it.
  // Several may be named ("sec" "ics"). Words outside the quotes are then not looked at.
  const named = quotedTerms(q)
  const typed = q.replace(/["\u201c\u201d\u201e\u201f]/g, ' ').trim().toLowerCase()
  const unknown = named.filter((t) => !rows.some((r) => isNamed(r.conf.acronym, [t])))
  const now = Date.now()
  const shown = rows.filter((r) => {
    const c = r.conf
    const tg = targets.get(r.key)
    // A closed deadline stays visible while one of our papers is still under review there.
    const reviewing = tg?.some((p) => p.status === 'submitted')
    // Closed is judged by the real closing moment, not the date: 17:00 PT on the 11th is still open on the morning of the 12th in Korea.
    const closedFor = (now - r.at) / 86400000
    if (closedFor > 0 && !reviewing && (!past || closedFor > PAST_DAYS)) return false
    if (area.length && !area.includes(c.area)) return false
    // Ticks within KIISE (or within BK21) widen the match; the two lists narrow each other.
    if (kiise.length && !kiise.includes(`k:${c.kiise}`)) return false
    if (bk.length && !bk.includes(`b:${c.bk ?? ''}`)) return false
    if (owner.length && !owner.includes(c.owner)) return false
    // As the row's badge reads: a side track added by hand is Not tracked, whatever it is stored as
    if (status.length && !status.includes(!guest && r.autoDiff ? 'changed' : r.added ? 'added' : r.status)) return false
    if (onlyTarget && !tg?.length) return false
    if (named.length) {
      if (!isNamed(c.acronym, named)) return false
    // Otherwise anywhere: the acronym, the full name, the track ("poster" finds "SIGMOD (Poster)") and the place; spaces around what was typed do not count.
    } else if (typed && !`${c.acronym} ${rowTrack(r)} ${c.name} ${r.location}`.toLowerCase().includes(typed)) return false
    return true
  })

  // Everything currently narrowing the table, as removable chips.
  const without = (list: string[], v: string) => list.filter((x) => x !== v)
  const active: { key: string; label: string; clear: () => void }[] = [
    ...area.map((v) => ({ key: `a${v}`, label: v, clear: () => setArea(without(area, v)) })),
    ...rank.map((v) => ({ key: `r${v}`, label: rankChip(v), clear: () => setRank(without(rank, v)) })),
    ...owner.map((v) => ({ key: `o${v}`, label: v ? `Owner: ${v}` : 'No owner', clear: () => setOwner(without(owner, v)) })),
    ...status.map((v) => ({ key: `s${v}`, label: STATUS_OPTIONS.find((o) => o.value === v)!.label, clear: () => setStatus(without(status, v)) })),
  ]
  // Show past year is not a filter: only its own button turns it on and off
  const clearAll = () => { setArea([]); setRank([]); setOwner([]); setStatus([]) }

  const firstFuture = shown.findIndex((r) => r.at > now)
  // Showing the past year puts a year of closed rows above today: the table is moved so that today stays in view.
  const todayRow = useRef<HTMLTableRowElement>(null)
  useEffect(() => { if (past) todayRow.current?.scrollIntoView({ block: 'center' }) }, [past])
  const confCount = new Set(shown.map((r) => r.confId)).size
  // What was typed is some conference's acronym, and other conferences came up with it ("sec" also finds every name with
  // "Security" in it): a strip on top of the table offers that conference alone. This is where the quotes are learnt.
  const hit = named.length || !typed ? undefined : shown.find((r) => isNamed(r.conf.acronym, [typed]))
  const exact = hit && shown.some((r) => !isNamed(r.conf.acronym, [typed])) ? venueOf(hit.conf.acronym).name : ''
  return (
    <section className="dl-page">
      <header className="page-head">
        <div>
          <h1>Deadlines</h1>
        </div>
      </header>


      <div className="filters">
        {/* The shortcut is shown as a small key at the right edge while the box is empty */}
        <span className="search-box">
          <input ref={searchRef} type="search" placeholder={active.length ? 'Search conferences' : `Search ${confCount} conferences`} value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); e.currentTarget.blur() } }} />
          {!q && <kbd>Ctrl K</kbd>}
        </span>
        <MultiFilter label="All areas" noun="Area" value={area} onChange={setArea} options={areas.map((a) => ({ value: a, label: AREAS[a] ? `${a} (${AREAS[a]})` : a }))} />
        <MultiFilter label="Any rank" noun="Rank" value={rank} onChange={setRank} options={RANK_OPTIONS} />
        {!guest && <MultiFilter label="Any owner" noun="Owner" value={owner} onChange={setOwner} options={[...sortMembers(data.members).map((m) => ({ value: m.name, label: m.name })), { value: '', label: 'Unassigned' }]} />}
        <MultiFilter label="Any status" noun="Status" value={status} onChange={setStatus} options={guest ? STATUS_OPTIONS.filter((o) => o.value !== 'changed') : STATUS_OPTIONS} />
        <button className={'toggle' + (past ? ' on' : '')} onClick={() => setPast(!past)} aria-pressed={past}>Show past year</button>
        <span className="grow" />
        {/* What the row colours mean: in the filter row, so the table gets the line this had */}
        {!guest && <span className="key-item"><i className="sw reviewing" /> Under review</span>}
        {!guest && <span className="key-item"><i className="sw targeted" /> Targeted</span>}
        {!guest && <button className={'only-ours' + (onlyTarget ? ' on' : '')} onClick={() => setOnlyTarget(!onlyTarget)} aria-pressed={onlyTarget}>
          <i className="switch" /> Our targets only
        </button>}
        {!guest && <button className="primary" onClick={() => setAddConf(true)}><Icon name="plus" size={14} /> New conference</button>}
      </div>

      {/* How many are left, and the filters in use, each with its own way out: a line that is there only while
          something is filtered or searched. Unfiltered, the search box says how many conferences there are. */}
      {(active.length > 0 || !!q.trim()) && (
        <div className="table-note">
          <span className="note-stats">
            <span><b>{confCount}</b> {confCount === 1 ? 'conference' : 'conferences'}</span>
            <span><b>{shown.length}</b> {shown.length === 1 ? 'deadline' : 'deadlines'}</span>
          </span>
          {active.length > 0 && <span className="active-filters">
            <b>{active.length} {active.length === 1 ? 'filter' : 'filters'}</b>
            {active.map((f) => (
              <button key={f.key} className="fchip" onClick={f.clear}>{f.label} <Icon name="close" size={11} /></button>
            ))}
            <button className="link clear-all" onClick={clearAll}>Clear all</button>
          </span>}
        </div>
      )}

      {exact && (
        <div className="exact-strip">
          <span>Everything with "{typed}" is shown.</span>
          <button className="link" onClick={() => setQ(`"${exact}"`)}>Show "{exact}" alone</button>
        </div>
      )}
      <div className={`card tablewrap${exact ? ' under-strip' : ''}`}>
        <table className="sched">
          {/* Fixed column widths: the layout must not shift when a filter changes which rows are shown. */}
          <colgroup>
            <col className="c-rank" /><col className="c-area" /><col className="c-conf" /><col className="c-date" /><col className="c-date" /><col className="c-left" />
            <col className="c-date" /><col className="c-review" /><col className="c-loc" />{!guest && <col className="c-target" />}{!guest && <col className="c-owner" />}<col className="c-status" />
          </colgroup>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Area</th>
              <th>Conference</th>
              <th className="c">Abstract</th>
              <th className="c">Submission</th>
              <th className="c">Left</th>
              <th className="c">Notification</th>
              <th className="c" title="Days from submission to notification">Review</th>
              <th>Location</th>
              {!guest && <th>Targeting</th>}
              {!guest && <th className="c">Owner</th>}
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => {
              const tg = targets.get(r.key) ?? []
              const est = r.status === 'estimated' ? ' est' : ''
              const tone = tg.some((p) => p.status === 'submitted') ? 'reviewing' : tg.length ? 'targeted' : ''
              return (
                <Fragment key={r.id}>
                  {i === firstFuture && (
                    <tr ref={todayRow} className={'todayrow' + (i === 0 ? ' first' : '')} aria-label={`Today, ${today}`}>
                      <td colSpan={5} />
                      <td><span title={today}>Today</span></td>
                      <td colSpan={COLS - 6} />
                    </tr>
                  )}
                  <tr className={[tone, r.at <= now ? 'past' : ''].join(' ')} onClick={() => setOpen(r)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setOpen(r)}>
                    <td><Rank conf={r.conf} /></td>
                    <td className="areacol">{r.conf.area ? <span title={areaName(r.conf.area)}>{r.conf.area}</span> : <span className="faint">–</span>}</td>
                    <td className="conf">
                      <div className="conf-top">
                        <b>{venueOf(r.conf.acronym).name}</b>
                        {rowTrack(r) && <span className="track">({rowTrack(r)})</span>}
                        {rowRound(r) && <span className="round">{rowRound(r)}</span>}
                      </div>
                    </td>
                    <td className={'date c' + est}>{fmt(r.abstract) || <span className="faint">–</span>}</td>
                    <td className={'date strong c' + est}>{fmt(r.deadline)}</td>
                    <td className="c"><Countdown deadline={r.deadline} today={today} at={r.at} assumed={!r.exact && r.status !== 'estimated'} /></td>
                    <td className={'date c emph' + (est || r.notiEstimated ? ' est' : '')}
                      title={r.noti && (est || r.notiEstimated) ? 'Estimated: the notification date has not been announced,\nso this is projected from the previous edition' : undefined}>{fmt(r.noti) || <span className="faint">TBD</span>}</td>
                    <td className="date c emph days">{r.noti ? `${diffDays(r.noti, r.deadline)}d` : <span className="faint">–</span>}</td>
                    {/* The place only: when the conference starts is in the row's details, so a row is one line high */}
                    <td className="two-line">
                      <Place location={r.location} />
                    </td>
                    {/* The chip and the + act on their own; the empty space around them is the row's, and opens it. */}
                    {!guest && <td>
                      <span className={'targeting' + (tg.length ? '' : ' none')}>
                        {/* One chip. A single paper opens at once; with more, the chip names the first, says how many
                            more there are in plain words, and opens the list of all of them. */}
                        {tg.length === 1 && (
                          <button className="paper-chip" onClick={(e) => { e.stopPropagation(); setPaper(tg[0]) }} title={`${tg[0].title} (${tg[0].members.join(', ')})`}>
                            <span>{tg[0].title}</span>
                          </button>
                        )}
                        {tg.length > 1 && (
                          <button className="paper-chip multi" aria-haspopup="menu"
                            onClick={(e) => {
                              e.stopPropagation()
                              const box = e.currentTarget.getBoundingClientRect()
                              setMore({ papers: tg, x: Math.max(8, Math.min(box.left, window.innerWidth - 296)), y: box.bottom + 4 })
                            }}>
                            <span>{tg[0].title}</span><em>and {tg.length - 1} more</em>
                          </button>
                        )}
                        {r.at > now && (
                          <button className="ghost add" title="Target this deadline with one of our papers" onClick={(e) => { e.stopPropagation(); setPick(r) }}><Icon name="plus" size={14} /></button>
                        )}
                      </span>
                    </td>}
                    {!guest && <td className="c owner-cell">
                      <span className={'owner-name' + (r.conf.owner ? '' : ' none')}>{r.conf.owner || '–'}</span>
                    </td>}
                    <td className="st-cell">
                      <StatusBadge row={r} />
                    </td>
                  </tr>
                </Fragment>
              )
            })}
            {shown.length === 0 && <tr><td colSpan={COLS} className="empty">
              {named.length > 0 && unknown.length === named.length
                ? <>No conference's acronym is exactly {unknown.map((t) => `"${t}"`).join(' or ')}. Without the quotes, the search looks everywhere. <button className="link" onClick={() => setQ(typed)}>Search without quotes</button></>
                : 'No deadlines match these filters.'}
            </td></tr>}
          </tbody>
        </table>
      </div>

      {open && <ConfDrawer row={open} onClose={() => setOpen(null)} />}
      {addConf && <ConfModal conf={null} onClose={() => setAddConf(false)} />}
      {pick && <TargetModal row={pick} onClose={() => setPick(null)} />}
      {more && (
        <div className="more-back" onClick={() => setMore(null)}>
          <div className="more-pop" role="menu" style={{ left: more.x, top: more.y }} onClick={(e) => e.stopPropagation()}>
            {more.papers.map((p) => (
              <button key={p.id} role="menuitem" onClick={() => { setMore(null); setPaper(p) }}>
                <b>{p.title}</b>
                <small className="muted">{p.members.join(', ') || 'Nobody yet'}</small>
              </button>
            ))}
          </div>
        </div>
      )}
      {paper && <PaperModal paper={paper} isNew={!data.papers.some((p) => p.id === paper.id)} onClose={() => setPaper(null)} />}
    </section>
  )
}
