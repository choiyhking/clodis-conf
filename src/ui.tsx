import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import {
  PAPER_STATUS, aimsAt, blankRow, countdown, diffDays, diffParts, flagOf, fmt, initials, isDate, paperLinks, rowLabel, rowOfTarget, sameRound, targetOf,
  settleStatus, siteUrl, sortMembers, statusLabel, timeLeft, toKST, uid, addDays, todayStr,
 AREAS, ownsConfs, idOf } from './logic'
import { useStore } from './store'
import type { Conf, Deadline, Paper, PaperStatus, PaperTarget, Row } from './types'

// ---------- small pieces ----------
const ICONS: Record<string, string> = {
  calendar: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  timeline: 'M3 6h10M7 12h12M3 18h8M3 3v18',
  papers: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5',
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z',
  lab: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  link: 'M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  plus: 'M12 5v14M5 12h14',
  close: 'M18 6 6 18M6 6l12 12',
  check: 'M20 6 9 17l-5-5',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  left: 'M15 18l-6-6 6-6',
  down: 'M6 9l6 6 6-6',
  right: 'M9 18l6-6-6-6',
  out: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
}
export function Icon({ name, size = 16 }: { name: keyof typeof ICONS | string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  )
}

/** A person shown as their name (given name for Korean names, initials otherwise) on their own colour. */
/**
 * A person, as a coloured name tag.
 *  - default: the name, or initials when it is too long to sit in a card ("Younghoon Choi" → "YC")
 *  - whole:   always the whole name — for places where the tag is the only mention of the person
 *  - dot:     just the person's colour, for places where the name is typed or written right beside it
 */
export function Avatar({ name, size = 22, whole = false, dot = false }: { name: string; size?: number; whole?: boolean; dot?: boolean }) {
  const { me } = useStore()
  if (!name) return null
  const unknown = name === '?'
  // Everyone is the same quiet grey; only your own name carries the accent colour, so "mine" stands out.
  const cls = unknown ? ' none' : name === me ? ' self' : ''
  if (dot) return <i className={'who-dot' + cls} />
  const n = name.trim()
  // A Korean name is always written whole: where a long one would be cut is anyone's guess. A long Latin name is its initials.
  const fits = /[가-힣]/.test(n) || n.length <= 8
  return (
    <span className={'avatar' + cls} title={unknown ? 'Not selected' : whole || fits ? undefined : n} style={{ height: size, fontSize: Math.min(13, Math.max(10.5, size * 0.5)) }}>
      {unknown ? '?' : whole || fits ? n : initials(n)}
    </span>
  )
}
export const Avatars = ({ names }: { names: string[] }) => (
  <span className="avatars">{names.map((n) => <Avatar key={n} name={n} />)}</span>
)

export function Rank({ conf }: { conf: Conf }) {
  return (
    <span className="rank">
      {/* Both slots are always rendered so the KIISE and BK columns line up down the table. */}
      {conf.kiise ? <span className={`pill kiise-${conf.kiise}`}>{conf.kiise}</span> : <span className="pill none" />}
      {conf.bk ? <span className={`pill bk bk-${conf.bk}`}>{conf.bk}</span> : <span className="pill none" />}
    </span>
  )
}

export function Place({ location }: { location: string }) {
  if (!location) return <span className="muted">TBD</span>
  const flag = flagOf(location)
  // Held in several cities at once ("Sydney, Australia; Atlanta, GA, USA; Paris, France"): the first is shown, the rest on hover.
  const first = location.split(';')[0].trim()
  return (
    <span className="place" title={location}>
      {flag && <span className={/\p{Regional_Indicator}/u.test(flag) ? 'flag' : 'flag sym'}>{flag}</span>}
      {first}
    </span>
  )
}

/**
 * Time left. Pass `at` (a row's exact closing moment) when there is one; plain dates fall back to whole days.
 * `assumed` adds a small mark when the closing time wasn't stated and 23:59 AoE was assumed; `quiet` leaves the mark
 * without its hint, where the same thing is written out beside it.
 */
export function Countdown({ deadline, today, at, assumed, quiet }: { deadline: string; today: string; at?: number; assumed?: boolean; quiet?: boolean }) {
  // Under a day the chip shows minutes, so it redraws every half minute.
  const [, tick] = useState(0)
  const near = !!at && at - Date.now() < 25 * 3600000 && at > Date.now()
  useEffect(() => {
    if (!near) return
    const id = setInterval(() => tick((n) => n + 1), 30000)
    return () => clearInterval(id)
  }, [near])
  if (at) {
    const t = timeLeft(at, Date.now())
    const kst = new Date(at).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16)
    const open = t.tone !== 'closed'
    return (
      <span className={'cd-wrap' + (assumed && open ? ' assumed' : '')} title={open && !assumed ? `Closes ${kst} KST` : undefined}>
        <span className={`cd ${t.tone}`}>{t.text}</span>
        {/* The mark is its own element, so its explanation shows on the mark and not on the whole chip */}
        {assumed && open && <i className="cd-mark" title={quiet ? undefined : `Time not given: 23:59 AoE assumed (${kst} KST)`} />}
      </span>
    )
  }
  const n = diffDays(deadline, today)
  const tone = n < 0 ? 'closed' : n <= 7 ? 'hot' : n <= 30 ? 'warm' : 'calm'
  return <span className={`cd ${tone}`}>{countdown(deadline, today)}</span>
}

/**
 * How far a row's dates can be trusted. A verified date that no longer matches what the collector reads is
 * shown as Changed instead of Verified, so there is always exactly one badge. Guests never see Changed.
 */
export function StatusBadge({ row }: { row: Row }) {
  const { guest } = useStore()
  const changed = !guest && !!row.autoDiff
  return (
    <span className={`status st-${changed ? 'changed' : row.added ? 'added' : row.status}`}>
      <i />
      {changed ? 'Changed' : statusLabel(row)}
    </span>
  )
}

// Windows open on top of one another (a conference's form over a deadline's, over the side window), oldest first.
const layers: object[] = []
/** Escape closes a window only while it is the top one, so one press never closes two and loses what was typed below. */
export function useEscape(onClose: () => void) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const me = {}
    layers.push(me)
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && layers[layers.length - 1] === me) close.current() }
    window.addEventListener('keydown', h)
    return () => {
      layers.splice(layers.indexOf(me), 1)
      window.removeEventListener('keydown', h)
    }
  }, [])
}

/** Whether what a form holds differs from what it opened with. Put back as it was, it is not changed. */
export function useDirty(value: unknown): boolean {
  const now = JSON.stringify(value)
  const first = useRef(now)
  return now !== first.current
}

/**
 * `dirty`: the form has changes that are not saved. Closing it by the way out (Escape, the ×, a click beside the
 * window) then asks first, since a slip of the hand would lose them. Saving closes it without asking.
 */
export function Modal({ title, heading, onClose: shut, children, wide, dirty }: { title: string; heading?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; dirty?: boolean }) {
  const onClose = () => { if (!dirty || confirm('Close without saving? Your changes will be lost.')) shut() }
  useEscape(onClose)
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        {/* The scrolling happens in here, so the window's rounded edge trims the scrollbar too */}
        <div className="modal-in">
          <header>
            <h2>{heading ?? title}</h2>
            <button className="ghost" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
          </header>
          {children}
        </div>
      </div>
    </div>
  )
}

export function Field({ label, children, span, two }: { label: string; children: ReactNode; span?: boolean; two?: boolean }) {
  return (
    <label className={'field' + (span ? ' span' : '') + (two ? ' cols2' : '')}>
      {/* The required mark is its own element: next to capitals ("URL*") the font would otherwise swap in a lower asterisk */}
      <span>{label.endsWith('*') ? <>{label.slice(0, -1)}<i className="req">*</i></> : label}</span>
      {children}
    </label>
  )
}

/**
 * A date typed as YYYY-MM-DD, with a button that opens the browser's calendar. A plain date input would show
 * its placeholder in the browser's own language, which is not English for everyone.
 */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/**
 * The calendar under a date box. The browser's own one changes size from month to month and looks different
 * in every browser; this one always shows six weeks, so nothing around it moves.
 */
function Calendar({ value, onPick }: { value: string; onPick: (v: string) => void }) {
  const today = todayStr()
  const [ym, setYm] = useState(() => (isDate(value) ? value : today).slice(0, 7))
  const [y, m] = ym.split('-').map(Number)
  const start = addDays(`${ym}-01`, -new Date(Date.UTC(y, m - 1, 1)).getUTCDay())
  const move = (n: number) => setYm(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7))
  return (
    // The pointer must not take the focus out of the date box, or the box would tidy itself mid-pick
    <div className="cal" role="dialog" aria-label="Pick a date" onMouseDown={(e) => e.preventDefault()}>
      <div className="cal-head">
        <button type="button" aria-label="Previous year" onClick={() => move(-12)}>«</button>
        <button type="button" aria-label="Previous month" onClick={() => move(-1)}>‹</button>
        <b>{MONTHS[m - 1]} {y}</b>
        <button type="button" aria-label="Next month" onClick={() => move(1)}>›</button>
        <button type="button" aria-label="Next year" onClick={() => move(12)}>»</button>
      </div>
      <div className="cal-grid">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <i key={i}>{d}</i>)}
        {Array.from({ length: 42 }, (_, i) => addDays(start, i)).map((d) => (
          <button type="button" key={d} onClick={() => onPick(d)}
            className={(d.slice(0, 7) === ym ? '' : 'out') + (d === value ? ' on' : '') + (d === today ? ' today' : '')}>{Number(d.slice(8))}</button>
        ))}
      </div>
      <div className="cal-foot">
        <button type="button" className="link" onClick={() => onPick('')}>Clear</button>
        <button type="button" className="link" onClick={() => onPick(today)}>Today</button>
      </div>
    </div>
  )
}

/**
 * Where a popup (calendar, pick list) goes, in screen coordinates. Windows scroll inside themselves, so a popup placed
 * inside one would be cut off at its edge; this one floats over it instead. It opens below its box when it fits there
 * or there is more room below, else above, and stays on screen. Scrolling anything but the popup, or resizing, closes it.
 * `box` holds both the box and the popup; `size` is 'same' for a popup as wide as its box, 'min' for one at least as wide.
 */
function usePopup(box: RefObject<HTMLElement | null>, pop: RefObject<HTMLElement | null>, open: boolean, close: () => void, size?: 'same' | 'min') {
  const [place, setPlace] = useState<CSSProperties | null>(null)
  useLayoutEffect(() => {
    if (!open || !box.current || !pop.current) return setPlace(null)
    const a = box.current.getBoundingClientRect(), p = pop.current.getBoundingClientRect()
    const width = size === 'same' ? a.width : size === 'min' ? Math.max(a.width, p.width) : p.width
    const below = innerHeight - a.bottom - 8, above = a.top - 8
    const down = p.height + 4 <= below || below >= above
    setPlace({
      position: 'fixed', right: 'auto', left: Math.max(8, Math.min(a.left, innerWidth - width - 8)),
      ...(size === 'same' ? { width } : size === 'min' ? { minWidth: a.width } : {}),
      // Below: from the box down, lifted only as far as needed to stay on screen. Above: kept against the box, so a list
      // that gets shorter while searching stays attached to it.
      ...(down ? { top: Math.max(8, Math.min(a.bottom + 4, innerHeight - p.height - 8)), bottom: 'auto' } : { top: 'auto', bottom: innerHeight - a.top + 4 }),
    })
  }, [open])
  useEffect(() => {
    if (!open) return
    const scrolled = (e: Event) => { if (!(e.target instanceof Node && pop.current?.contains(e.target))) close() }
    addEventListener('scroll', scrolled, true)
    addEventListener('resize', close)
    return () => { removeEventListener('scroll', scrolled, true); removeEventListener('resize', close) }
  }, [open])
  return place ?? undefined
}

export function DateInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const pop = useRef<HTMLSpanElement>(null)
  const place = usePopup(box, pop, open, () => setOpen(false))
  useEffect(() => setText(value), [value])
  // The calendar closes when anything outside it is pressed
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])
  const tidy = (s: string) => {
    const m = s.trim().match(/^(\d{4})[-./ ]?(\d{1,2})[-./ ]?(\d{1,2})$/)
    return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : ''
  }
  return (
    <span className="date-in" ref={box} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } }}>
      <input type="text" inputMode="numeric" placeholder="YYYY-MM-DD" value={text}
        onChange={(e) => { const s = e.target.value; setText(s); if (!s.trim()) onChange(''); else if (isDate(s.trim())) onChange(s.trim()) }}
        onBlur={() => { if (!text.trim()) return; const t = tidy(text); if (t && isDate(t)) { onChange(t); setText(t) } else setText(value) }} />
      <button type="button" aria-label="Open calendar" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="calendar" size={14} /></button>
      {open && <span className="cal-pop" ref={pop} style={place}><Calendar value={value} onPick={(v) => { onChange(v); setText(v); setOpen(false) }} /></span>}
    </span>
  )
}

/** A time of day typed as text ("17:00", "1700", "9:5" is not one): no browser time wheel. */
export function TimeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const tidy = (s: string) => {
    const m = s.trim().match(/^(\d{1,2})[:. ]?(\d{2})$/)
    return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : ''
  }
  return (
    <input type="text" inputMode="numeric" placeholder="23:59" aria-label="Closing time" value={text}
      onChange={(e) => { const s = e.target.value; setText(s); if (!s.trim()) onChange(''); else if (/^\d{2}:\d{2}$/.test(s.trim()) && tidy(s)) onChange(s.trim()) }}
      onBlur={() => { if (!text.trim()) return; const t = tidy(text); if (t) { onChange(t); setText(t) } else setText(value) }} />
  )
}

export function toDeadline(r: Row): Deadline {
  const { conf: _c, virtual: _v, derivedFrom: _d, autoDiff: _a, autoNow: _n, sources: _s, evidence: _e, at: _at, exact: _x, key: _k, track: _t, seq: _q, of: _o, ...d } = r
  return d
}

/** Mark a row as checked by a person, keeping its current values. */
export function useVerify() {
  const { save, me, today } = useStore()
  return (r: Row, patch: Partial<Deadline> = {}) =>
    save('deadlines', {
      ...toDeadline(r),
      ...patch,
      status: 'verified',
      notiEstimated: false,
      checkedAt: today,
      checkedBy: me || r.checkedBy,
      // What the collectors show at this moment has been seen: only a later change raises "Changed" again.
      autoSig: r.autoNow ?? r.autoSig,
    })
}

// ---------- deadline editor ----------
/**
 * `newConf` is a conference that is not stored yet: it is stored together with this, its first deadline, so that
 * giving up here leaves nothing behind (a conference without a deadline has no row, and could not be opened again).
 * `onBack` then returns to the conference's own form.
 */
export function DeadlineModal({ row, onClose, newConf, onBack }: { row: Row; onClose: () => void; newConf?: Conf; onBack?: () => void }) {
  const { save, remove, me, today, data } = useStore()
  const [d, setD] = useState<Deadline>(() => toDeadline(row))
  const [editConf, setEditConf] = useState(false) // the conference itself (name, rank, area, owner)
  // Rounds are numbered from the collected dates ("1/2"), so the box is for a named track only. A number that is
  // already on the row is kept as it is when the box is left empty.
  const numbered = /^\d+\/\d+$/.test(row.round)
  const [track, setTrack] = useState(numbered ? '' : row.round)
  const dirty = useDirty([d, track]) || !!newConf // a new conference is not stored until its first deadline is: leaving here loses it
  const [showTrack] = useState(() => !!row.added || !!newConf || (!numbered && !!row.round))
  const backed = !row.added && (!!row.sources?.length || !!row.autoDiff) // a collected round lies under this saved row
  const adding = !!row.added && row.virtual // a new deadline of its own, for a track the site does not collect
  const conf = data.conferences.find((x) => x.id === row.confId) ?? row.conf
  // The conference was deleted from its own form, opened on top of this one: there is nothing left to edit, and
  // saving here would store a deadline that belongs to no conference.
  const gone = !newConf && !data.conferences.some((x) => x.id === row.confId)
  useEffect(() => { if (gone) onClose() }, [gone, onClose])
  const set = (k: keyof Deadline, v: string | number) => setD((p) => ({ ...p, [k]: v }))
  const date = (k: 'abstract' | 'deadline' | 'noti' | 'event', label: string) => (
    <Field label={label}>
      <DateInput value={d[k]} onChange={(v) => set(k, v)} />
    </Field>
  )
  const applyAuto = () =>
    row.autoDiff &&
    setD((p) => ({ ...p, abstract: row.autoDiff!.abstract || p.abstract, deadline: row.autoDiff!.deadline, noti: row.autoDiff!.noti || p.noti, ...(row.autoDiff!.clock ? { time: row.autoDiff!.time, tz: row.autoDiff!.tz || 'AoE' } : {}) }))
  // Dates that are out of order are almost always a typo, but saving is still allowed.
  const odd = [
    d.abstract && d.deadline && d.abstract > d.deadline && 'The abstract date is after the submission deadline.',
    d.noti && d.deadline && d.noti < d.deadline && 'The notification date is before the submission deadline.',
    d.event && d.event < (d.noti || d.deadline) && `The conference starts before the ${d.noti ? 'notification date' : 'submission deadline'}.`,
  ].filter(Boolean) as string[]
  const submit = async () => {
    if (row.added && !track.trim()) return alert('Name the track, e.g., Short or Poster.')
    // The URL is where the agent starts reading a new conference, and where a member checks a saved deadline.
    const noDate = !isDate(d.deadline)
    const noUrl = !/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(siteUrl(d.url))
    if (noDate && noUrl) return alert('A submission deadline and a URL are required.')
    if (noDate) return alert('A submission deadline is required.')
    if (noUrl) return alert('A URL is required.')
    // The edition is part of the round's name: a slip here files the deadline under another edition. The year it
    // already had is always accepted (an old deadline can still be corrected).
    const thisYear = Number(today.slice(0, 4))
    if (!Number.isInteger(d.year) || (d.year !== row.year && (d.year < thisYear - 1 || d.year > thisYear + 5)))
      return alert(`The edition is the year the conference is held: a year from ${thisYear - 1} to ${thisYear + 5}.`)
    if (newConf) await save('conferences', newConf)
    await save('deadlines', {
      ...d,
      round: track.trim() || (numbered ? row.round : ''),
      // A new conference whose first deadline names a track ("Poster") starts with that side track: like any track
      // added by hand it is not collected. Its main track appears once the agent has read the site.
      ...(newConf && track.trim() ? { added: true } : {}),
      status: 'verified',
      notiEstimated: false,
      checkedAt: today,
      checkedBy: me || d.checkedBy,
      source: row.status === 'verified' ? d.source : 'manual',
      // Saved by hand next to what the collectors show now: a date corrected here is not "Changed" the moment it is
      // saved, only once the collected dates change again.
      autoSig: row.autoNow ?? d.autoSig,
      url: siteUrl(d.url),
      time: d.time || '',
      tz: d.time ? d.tz || 'AoE' : '',
    })
    onClose()
  }
  return (
    <Modal title={`Dates for ${rowLabel(row)}`} heading={<span className="h-conf">{rowLabel(row)}</span>} onClose={onClose} wide dirty={dirty}>
      {row.added ? (
        <>
          <p className="muted">For a side track, e.g., poster or short paper.</p>
          {/* The one thing to know about such a deadline, so it stands in the warning colour and not in the grey note */}
          <div className="notice plain" role="note">
            <span><b>Not tracked.</b> This deadline is never updated automatically. Update it by hand if it changes.</span>
          </div>
        </>
      ) : newConf ? <>
        <p className="muted">Enter the conference information. It is updated from the site every day.</p>
        {/* A named track makes this a side track: said the moment a name is typed, as in the side-track window */}
        {track.trim() && (
          <div className="notice plain" role="note">
            <span><b>Not tracked.</b> This deadline is never updated automatically. Update it by hand if it changes.</span>
          </div>
        )}
      </> : <p className="muted">
        Check the information against the conference site before saving. It is saved as <b>Verified</b>{me ? ` by ${me}` : ''}.<br />If the site differs later, the row shows <b>Changed</b>.
      </p>}
      {row.autoDiff && (
        <div className="notice">
          <span>
            Collected: {diffParts(row).map((p) => <span key={p.label} className="pair">{p.label.toLowerCase()} <b>{p.value}</b></span>)}
          </span>
          <button onClick={applyAuto}>Use these</button>
        </div>
      )}
      {d.url && <p><a href={siteUrl(d.url)} target="_blank" rel="noreferrer">Open conference site <Icon name="link" size={13} /></a></p>}
      {/* Which round this is, then its dates in the order they happen, then where and when the conference is. */}
      <div className="grid g3">
        <Field label="Edition (year)"><input type="number" value={d.year || ''} onChange={(e) => set('year', Number(e.target.value))} /></Field>
        {/* A main-track deadline has no track to name: its rounds are numbered automatically, and a side track is
            added from the conference's details ("Add a side track"). So the box is greyed out there, except for a
            deadline that already has a name. */}
        <Field label={row.added ? 'Track*' : newConf ? 'Track (leave empty for the main track)' : 'Track'} two>
          <input value={track} onChange={(e) => setTrack(e.target.value)} disabled={!showTrack} placeholder={showTrack ? 'e.g., Short, Poster, Demo, Industry' : 'Main'} autoFocus={adding} />
        </Field>
        {date('abstract', 'Abstract')}
        {date('deadline', 'Submission*')}
        <Field label="Closing time (if empty, 23:59 AoE)">
          <div className="time-tz">
            <TimeInput value={d.time ?? ''} onChange={(v) => set('time', v)} />
            <select value={d.time ? d.tz || 'AoE' : ''} disabled={!d.time} onChange={(e) => set('tz', e.target.value)}>
              {!d.time && <option value="">AoE</option>}
              {[...new Set(['AoE', 'UTC', 'PT', 'ET', 'CET', 'KST', ...(d.tz ? [d.tz] : [])])].map((z) => <option key={z}>{z}</option>)}
            </select>
          </div>
        </Field>
        {date('noti', 'Notification')}
        {date('event', 'Conference starts')}
        <Field label="Location"><input value={d.location} onChange={(e) => set('location', e.target.value)} placeholder="City, Country or Virtual" /></Field>
        <Field label="URL*" span><input value={d.url} onChange={(e) => set('url', e.target.value)} /></Field>
        <Field label="Note" span><input value={d.note} onChange={(e) => set('note', e.target.value)} /></Field>
      </div>
      {odd.length > 0 && <p className="form-warn">{odd.join(' ')} Check the dates.</p>}
      <footer>
        {!row.virtual && !backed && (
          // Only a deadline with no collected round under it can be deleted. One that has a round would only go back to
          // Auto with the collected dates, which "Use these" already gives; so there is no button for it.
          <button className="danger" onClick={async () => { if (confirm('Delete this deadline?')) { await remove('deadlines', row.id); onClose() } }}>Delete</button>
        )}
        {newConf ? onBack && <button onClick={onBack}>Back</button> : <button onClick={() => setEditConf(true)}>Edit conference</button>}
        <span className="grow" />
        <button className="primary" onClick={submit}>{newConf ? 'Add conference' : adding ? 'Add side track' : 'Save as verified'}</button>
      </footer>
      {editConf && <ConfModal conf={conf} onClose={() => setEditConf(false)} />}
    </Modal>
  )
}

// ---------- conference editor ----------
/** A row of mutually exclusive buttons, for the handful of fields with three or four possible values. */
function Choice<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: string; title?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg choice" role="radiogroup">
      {options.map((o) => (
        <button type="button" key={String(o.value)} role="radio" aria-checked={o.value === value} title={o.title} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** The area box: the code alone when closed ("SE"), and a list under it that spells each code out. */
function AreaPick({ value, areas, onChange }: { value: string; areas: string[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const pop = useRef<HTMLUListElement>(null)
  const place = usePopup(box, pop, open, () => setOpen(false), 'min')
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', h)
    // Only the list itself scrolls to the chosen area: scrolling the window around it would close the list
    const on = pop.current?.querySelector<HTMLElement>('.on')
    if (on && pop.current) pop.current.scrollTop = on.offsetTop - pop.current.clientHeight / 2
    return () => document.removeEventListener('mousedown', h)
  }, [open])
  return (
    <span className="pick" ref={box} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } }}>
      <button type="button" className="pick-box" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={value ? '' : 'faint'}>{value || 'Not set'}</span><Icon name="down" size={14} />
      </button>
      {open && (
        <ul className="pick-list" role="listbox" ref={pop} style={place}>
          {['', ...areas].map((a) => (
            <li key={a}>
              <button type="button" role="option" aria-selected={a === value} className={a === value ? 'on' : ''} onClick={() => { onChange(a); setOpen(false) }}>
                <b>{a || 'Not set'}</b>{AREAS[a] && <span>{AREAS[a]}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </span>
  )
}

export function ConfModal({ conf, onClose }: { conf: Conf | null; onClose: () => void }) {
  const { save, remove, data, today } = useStore()
  const [first, setFirst] = useState<Row | null>(null)
  const [c, setC] = useState<Conf>(() => conf ?? { id: '', acronym: '', name: '', area: '', kiise: '', bk: null, blind: '', owner: '' })
  const dirty = useDirty(c)
  // Every conference on the KIISE and BK lists: picking one fills in its name, grades and area.
  const [grades, setGrades] = useState<Conf[]>([])
  useEffect(() => {
    fetch('./data/grades.json')
      .then((r) => r.json())
      .then((list: Conf[]) => setGrades(list))
      .catch(() => {})
  }, [])
  const set = <K extends keyof Conf>(k: K, v: Conf[K]) => setC((p) => ({ ...p, [k]: v }))
  const slug = idOf

  // The KIISE sub-fields, then anything else already in use.
  const areas = useMemo(() => [...new Set([...Object.keys(AREAS), ...data.conferences.map((x) => x.area).filter(Boolean).sort()])], [data.conferences])

  // The conferences one can pick: those on the KIISE and BK lists, as the list writes them ("CLOUD").
  const known = useMemo(() => grades.map((g) => ({ key: g.id, acronym: g.acronym, name: g.name, grade: g })), [grades])
  type Known = (typeof known)[number]
  const q = c.acronym.trim().toLowerCase()
  const [cur, setCur] = useState<Known | undefined>(undefined)
  const linked = !conf ? cur : undefined
  // Offered while one types, until one is picked (or the field is left). An acronym typed out in full already links
  // its conference and stands first in the list ("icse": ICSE, then ICSE-SEIP…); picking it closes the list.
  const [listOpen, setListOpen] = useState(true)
  const matches = !conf && q.length >= 2 && listOpen
    ? known.filter((x) => x.acronym.toLowerCase().includes(q)).sort((a, b) => Number(b.acronym.toLowerCase() === q) - Number(a.acronym.toLowerCase() === q)).slice(0, 6)
    : []
  // Already tracked: under the same id, or under another acronym the grade list writes the same way ("ATC", stored as sigops-atc)
  const tracked = !conf && !!q ? data.conferences.find((x) => x.id === slug(c.acronym) || slug(x.acronym) === slug(c.acronym)) : undefined
  const dup = !!tracked
  // The conference a typed acronym names: the only one on the list with exactly that acronym.
  const exact = (s: string) => {
    const same = known.filter((x) => x.acronym.toLowerCase() === s.trim().toLowerCase())
    return same.length === 1 ? same[0] : undefined
  }
  // What the linked conference filled in. It goes when the link does, except where somebody has typed over it.
  const [filled, setFilled] = useState<Partial<Pick<Conf, 'name' | 'kiise' | 'bk' | 'area'>>>({})
  const relink = (acronym: string, x?: Known) => {
    const p: Conf = {
      ...c,
      name: filled.name !== undefined && c.name === filled.name ? '' : c.name,
      kiise: filled.kiise !== undefined && c.kiise === filled.kiise ? '' : c.kiise,
      bk: filled.bk !== undefined && c.bk === filled.bk ? null : c.bk,
      area: filled.area !== undefined && c.area === filled.area ? '' : c.area,
    }
    const g = x?.grade
    const f: typeof filled = {}
    if (x && !p.name && x.name) f.name = x.name
    if (g?.kiise) f.kiise = g.kiise
    if (g?.bk != null) f.bk = g.bk
    if (g?.area) f.area = g.area
    setFilled(f)
    setCur(x)
    setC({ ...p, ...f, acronym })
  }
  const link = (x: Known) => {
    relink(x.acronym, x)
    setListOpen(false)
  }
  const type = (v: string) => {
    if (conf) return set('acronym', v)
    setListOpen(true)
    const x = exact(v)
    if (x && x.key === cur?.key) return set('acronym', v) // still the same conference: only its case or a space changed
    relink(v, x)
  }

  const submit = async () => {
    if (!c.acronym.trim()) return alert('An acronym is required.')
    const id = conf?.id ?? slug(c.acronym)
    if (!id) return alert('The acronym needs at least one letter or digit.')
    if (!conf && (dup || data.conferences.some((x) => x.id === id))) return alert('This conference is already tracked.')
    // A conference on the grade list is written the way the list writes it ("sosp" typed is SOSP)
    const acronym = !conf && linked && linked.acronym.toLowerCase() === q ? linked.acronym : c.acronym.trim()
    const saved = { ...c, acronym, id }
    // A new conference has no dates until the agent reads its site the next morning, and without one it would not
    // show in the table. So its first deadline is asked for right away, and the conference is stored only with it.
    if (!conf) return setFirst(blankRow(saved, Number(today.slice(0, 4)) + 1))
    await save('conferences', saved)
    onClose()
  }
  if (first) return <DeadlineModal row={first} newConf={first.conf} onBack={() => setFirst(null)} onClose={onClose} />

  return (
    <Modal title={conf ? `Edit ${conf.acronym}` : 'New conference'} onClose={onClose} dirty={dirty}>
      <div className="grid conf-form">
        <div className="field span">
          <span>Acronym<i className="req">*</i></span>
          {/* The suggestions open over what is below, so the window keeps its size while one types */}
          <div className="suggest-wrap">
            <input value={c.acronym} onChange={(e) => type(e.target.value)} autoFocus={!conf} placeholder="e.g., SIGMOD"
              onBlur={() => setListOpen(false)} onFocus={() => setListOpen(true)} onKeyDown={(e) => e.key === 'Escape' && matches.length > 0 && (e.stopPropagation(), setListOpen(false))} />
            {matches.length > 0 && (
              <ul className="suggest">
                {matches.map((x) => (
                  <li key={x.key}>
                    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => link(x)} title={x.name}><b>{x.acronym}</b> <small className="muted">{x.name}</small></button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {/* Only while adding: an existing conference has nothing to say here. Its line is kept, empty until two
              letters are typed, so the window does not grow when it appears. */}
          {!conf && (
            <small className={'collect ' + (linked && !dup ? 'on' : '')} style={dup || q.length >= 2 ? undefined : { visibility: 'hidden' }}>
              {dup
                ? <><i className="dot warn" /> {tracked?.acronym} is already tracked. Edit it from the Deadlines table.</>
                : linked
                ? <><i className="dot ok" /> On the KIISE/BK21 list. Name, rank and area are filled in.</>
                : <><i className="dot" /> Not on the KIISE/BK21 list. Enter its details yourself.</>}
            </small>
          )}
        </div>
        <Field label="Full name" span><input value={c.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g., ACM SIGMOD International Conference on Management of Data" /></Field>

        {/* The areas are the KIISE list's own (grades.json), so there is nothing to add here */}
        <div className="field">
          <span>Area</span>
          <AreaPick value={c.area} areas={areas} onChange={(v) => set('area', v)} />
        </div>
        {data.members.some(ownsConfs) ? (
          // Shared out among the students by the site: shown, not chosen
          <Field label="Owner"><input value={c.owner || 'Assigned automatically'} readOnly disabled /></Field>
        ) : (
          <Field label="Owner">
            <select value={c.owner} onChange={(e) => set('owner', e.target.value)}>
              <option value="">Unassigned</option>
              {sortMembers(data.members).map((m) => <option key={m.id}>{m.name}</option>)}
            </select>
          </Field>
        )}

        <div className="field">
          <span>KIISE rank</span>
          <Choice value={c.kiise} onChange={(v) => set('kiise', v)} options={[{ value: '', label: 'None' }, { value: 'A', label: 'A' }, { value: 'S', label: 'S' }]} />
        </div>
        <div className="field">
          <span>BK21 IF</span>
          <Choice value={c.bk ?? 0} onChange={(v) => set('bk', v || null)} options={[{ value: 0, label: 'None' }, ...[1, 2, 3, 4].map((n) => ({ value: n, label: String(n) }))]} />
        </div>
        <div className="field span">
          <span>Review</span>
          <Choice value={c.blind} onChange={(v) => set('blind', v)} options={[{ value: '', label: 'Unknown' }, { value: 'Single', label: 'Single-blind' }, { value: 'Double', label: 'Double-blind' }, { value: 'Triple', label: 'Triple-blind' }]} />
        </div>
      </div>
      <footer>
        {conf && (
          <button className="danger" onClick={async () => {
            // Papers aimed at it. One still being written loses its target and is back to researching. One already
            // sent there keeps the venue by name, as a venue that is not tracked: where it was submitted must not be lost.
            const aimed = data.papers.filter((p) => p.target?.confId === conf.id)
            const note = aimed.length
              ? `\n\n${aimed.length} paper${aimed.length > 1 ? 's are' : ' is'} aimed at it. A paper still being written goes back to Researching with no target; one already submitted keeps the name, as a venue that is not tracked.`
              : ''
            if (!confirm(`Delete ${conf.acronym} and all of its deadlines?${note}`)) return
            for (const p of aimed) await save('papers', p.status === 'writing' || p.status === 'research' ? settleStatus({ ...p, target: null }) : { ...p, target: { ...p.target!, confId: '' } })
            for (const d of data.deadlines.filter((x) => x.confId === conf.id)) await remove('deadlines', d.id)
            await remove('conferences', conf.id)
            onClose()
          }}>Delete conference</button>
        )}
        <span className="grow" />
        <button className="primary" onClick={submit}>{conf ? 'Save' : 'Next'}</button>
      </footer>
    </Modal>
  )
}

// ---------- multi-select filter ----------
export interface FilterOption { value: string; label: string; group?: string }
/**
 * A filter dropdown where several values can be ticked. Nothing ticked means "no filter".
 * Options may be grouped (e.g. KIISE / BK21); the caller decides how groups combine.
 */
export function MultiFilter({ label, noun, options, value, onChange, names }: { label: string; noun: string; options: FilterOption[]; value: string[]; onChange: (v: string[]) => void; names?: boolean }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])
  const chosen = options.filter((o) => value.includes(o.value))
  // Just the count: which values are ticked shows when the list is opened.
  // In a form (`names`) the button is the field itself, so it lists what is ticked.
  const summary = chosen.length === 0 ? label : names ? chosen.map((o) => o.label).join(', ') : `${noun} · ${chosen.length}`
  const groups = [...new Set(options.map((o) => o.group ?? ''))]
  return (
    <div className={'mf' + (names ? ' block' : '')} ref={ref} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } }}>
      <button type="button" className={'mf-btn' + (chosen.length ? ' on' : '')} onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} aria-label={label}>
        <span>{summary}</span> <Icon name="down" size={14} />
      </button>
      {open && (
        <div className="mf-pop" role="listbox" aria-multiselectable>
          {groups.map((g) => (
            <div key={g || 'all'}>
              {g && <h3>{g}</h3>}
              {options.filter((o) => (o.group ?? '') === g).map((o) => (
                <label key={o.value} className="mf-item">
                  <input type="checkbox" checked={value.includes(o.value)} onChange={() => toggle(o.value)} /> {o.label}
                </label>
              ))}
            </div>
          ))}
          <button type="button" className="ghost mf-clear" onClick={() => onChange([])} disabled={!chosen.length}>Clear</button>
        </div>
      )}
    </div>
  )
}

// ---------- target picker ----------
/** Dropdown for a paper's target: venue, deadline and time left side by side, with a search box. */
function TargetPicker({ value, rows, today, onPick }: { value: PaperTarget | null; rows: Row[]; today: string; onPick: (r: Row | null | 'other') => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const place = usePopup(ref, pop, open, () => setOpen(false), 'same')
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])
  const same = (r: Row) => aimsAt(value, r, rows)
  const current = rows.find(same)
  const list = rows.filter((r) => !q || `${rowLabel(r)} ${r.conf.name}`.toLowerCase().includes(q.toLowerCase()))
  const choose = (r: Row | null | 'other') => { onPick(r); setOpen(false); setQ('') }
  return (
    <div className="tp" ref={ref} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } }}>
      <button type="button" className="tp-btn" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open}>
        {value && !value.confId ? (
          // A venue typed in below: the box only says which kind of target this is
          <><b>Other venue</b><span className="muted">(e.g., journal, domestic conference)</span></>
        ) : value ? (
          <>
            <b>{value.label}</b>
            <span className={'tp-date' + (current?.status === 'estimated' ? ' est' : '')}>{value.deadline}</span>
            {current ? <Countdown deadline={current.deadline} today={today} at={current.at} /> : <span className="cd closed">Closed</span>}
          </>
        ) : <span className="muted">Choose a conference</span>}
        <Icon name="down" size={14} />
      </button>
      {open && (
        <div className="tp-pop" ref={pop} style={place}>
          <input autoFocus type="search" placeholder="Search conferences" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul role="listbox">
            <li><button type="button" className={'tp-item' + (value && !value.confId ? ' on' : '')} onClick={() => choose('other')}><span><b>Other venue</b> <span className="muted">(e.g., journal, domestic conference)</span></span></button></li>
            {list.map((r) => (
              <li key={r.id}>
                <button type="button" className={'tp-item' + (same(r) ? ' on' : '')} role="option" aria-selected={same(r)} onClick={() => choose(r)}>
                  <b>{rowLabel(r)}</b>
                  <span className={'tp-date' + (r.status === 'estimated' ? ' est' : '')}>{r.deadline}</span>
                  <Countdown deadline={r.deadline} today={today} at={r.at} />
                </button>
              </li>
            ))}
            {list.length === 0 && <li className="tp-none muted">No upcoming deadline matches.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}

// ---------- paper editor ----------
export const newPaper = (me: string, today: string, row?: Row): Paper => ({
  id: uid(),
  title: '',
  group: '',
  members: me ? [me] : [],
  start: today,
  status: row ? 'writing' : 'research',
  target: row ? targetOf(row) : null,
  history: [],
  note: '',
  link: '',
})
const RESULT_LABEL = { accepted: 'Accepted', rejected: 'Rejected' } as const

export function PaperModal({ paper, isNew, onClose }: { paper: Paper; isNew?: boolean; onClose: () => void }) {
  const { save, remove, data, rows, today } = useStore()
  const [p, setP] = useState<Paper>(paper)
  // Choosing or clearing a target moves the paper between Researching and In progress by itself.
  // A new target is a new attempt: what was true of the last review (its own result date, a revision) goes, and so
  // does its result. A paper that was rejected (or accepted) there is being written again for the new venue, as
  // when it is re-targeted from a deadline; left as Rejected, saving would record a rejection at the new venue.
  const set = <K extends keyof Paper>(k: K, v: Paper[K]) => {
    if (k !== 'target') return setP((x) => ({ ...x, [k]: v }))
    const t = v as Paper['target']
    if (t?.confId && sameRound(t, p.target)) return // the same round again
    if (t && !t.confId && p.target && !p.target.confId) return // "Other venue" again: what was typed for it stays
    setResultOn('')
    setP((x) => settleStatus({ ...x, target: t, status: x.status === 'rejected' || x.status === 'accepted' ? 'writing' : x.status, resultDue: undefined, revision: false, revisionDue: undefined, revisionOn: undefined }))
  }
  const topics = useMemo(() => [...new Set(data.papers.map((x) => x.group).filter(Boolean))].sort(), [data.papers])
  const [newTopic, setNewTopic] = useState(() => !!paper.group && !data.papers.some((x) => x.id !== paper.id && x.group === paper.group) && !data.papers.some((x) => x.group === paper.group))
  // Still open, by the closing moment and not the date: an AoE deadline is open through most of the next day in Korea.
  const upcoming = useMemo(() => { const now = Date.now(); return rows.filter((r) => r.at > now) }, [rows, today])
  // A venue that is not tracked: its name and dates are typed here. Editing them is not a new attempt.
  const researching = p.status === 'research' // still being worked on: no venue is chosen yet
  const other = !researching && !!p.target && !p.target.confId
  const setOther = (v: Partial<PaperTarget>) => setP((x) => ({ ...x, target: { ...x.target!, ...v } }))
  const sameAttempt = (x: Paper) => x.history.some((h) => h.label === x.target!.label && h.deadline === x.target!.deadline)
  const links = paperLinks(p)
  const setLinks = (v: string[]) => setP((x) => ({ ...x, links: v, link: '' }))
  // Dates after acceptance: camera-ready and anything the authors add. Until someone edits them they are the
  // conference's collected dates after the result, or one empty line. Lines without a date are not saved.
  const [afterTouched, setAfterTouched] = useState(false)
  const accepted = p.status === 'accepted'
  const suggested = accepted ? [{ label: '', date: '' }] : [] // one empty line to fill in; no name is put there unasked
  const own = accepted && (afterTouched || !!p.after?.length) // the authors keep their own list; otherwise it follows the conference
  const after = own ? p.after ?? [] : suggested
  const setAfter = (v: { label: string; date: string }[]) => { setAfterTouched(true); setP((x) => ({ ...x, after: v })) }
  // The day the result actually arrived: an early reject comes before the notification date, a decision on a
  // revision after it. Kept on the attempt's history entry.
  const attempt = p.target ? p.history.find((h) => h.label === p.target!.label && h.deadline === p.target!.deadline) : undefined
  const [resultOn, setResultOn] = useState(attempt?.date ?? '')
  const dirty = useDirty([p, resultOn])
  const decided = p.status === 'accepted' || p.status === 'rejected'
  const confStart = p.target ? (rowOfTarget(p.target, rows) ?? rows.find((r) => r.confId === p.target!.confId && r.year === p.target!.year))?.event ?? '' : ''
  const submit = async () => {
    if (!p.title.trim()) return alert('Give the paper a working title.')
    if (!researching && !p.target) return alert('Choose a target, or set the status to Researching if there is none yet.')
    if (other && (!p.target!.label.trim() || !isDate(p.target!.deadline))) return alert('The other venue needs a name and a submission date.')
    let history = p.history
    if (decided && p.target) {
      const on = isDate(resultOn) ? resultOn : today
      history = sameAttempt(p)
        ? history.map((h) => (h.label === p.target!.label && h.deadline === p.target!.deadline ? { ...h, result: p.status as 'accepted' | 'rejected', date: on } : h))
        : [...history, { label: p.target.label, deadline: p.target.deadline, result: p.status as 'accepted' | 'rejected', date: on }]
    }
    // The record of results is not edited by hand. Only a result marked by mistake goes: putting the paper back
    // to writing or under review at the same venue takes that attempt's entry with it. Back to researching is not
    // that: the paper leaves the venue, and what happened there stays on record.
    if (!decided && !researching && p.target) history = history.filter((h) => !(h.label === p.target!.label && h.deadline === p.target!.deadline))
    // What belongs to a review in progress is kept only while the paper is under review.
    const reviewing = p.status === 'submitted' && !!p.target
    const due = reviewing && isDate(p.resultDue ?? '') && p.resultDue !== p.target!.noti ? p.resultDue : undefined
    await save('papers', {
      ...p, group: p.group.trim(), target: researching ? null : p.target, history, links: links.map((l) => l.trim()).filter(Boolean), link: '',
      after: (own ? after : []).filter((a) => a.label.trim() && isDate(a.date)).map((a) => ({ label: a.label.trim(), date: a.date })),
      resultDue: due, revision: reviewing && !!p.revision, revisionDue: reviewing && p.revision && isDate(p.revisionDue ?? '') ? p.revisionDue : undefined, revisionOn: reviewing && p.revision && isDate(p.revisionOn ?? '') ? p.revisionOn : undefined,
    })
    onClose()
  }
  return (
    <Modal title={isNew ? 'New paper' : `Paper: ${paper.title}`} heading={isNew ? undefined : <span className="h-conf">{paper.title || 'Untitled'}</span>} onClose={onClose} wide dirty={dirty}>
      <div className="grid">
        <Field label="Title*" span>
          <input value={p.title} onChange={(e) => set('title', e.target.value)} autoFocus={isNew} />
        </Field>
        <Field label="Research topic" span>
          {newTopic || topics.length === 0 ? (
            <span className="combo">
              <input value={p.group} onChange={(e) => set('group', e.target.value)} placeholder="Name the new topic" autoFocus={newTopic} />
              {topics.length > 0 && <button onClick={() => { setNewTopic(false); set('group', '') }}>Cancel</button>}
            </span>
          ) : (
            <span className="combo">
              {/* No "No topic" choice: a paper without one shows a greyed "Choose a topic" that cannot be picked */}
              <select className={p.group ? '' : 'unset'} value={p.group} onChange={(e) => set('group', e.target.value)}>
                <option value="" hidden>Choose a topic</option>
                {topics.map((g) => <option key={g}>{g}</option>)}
              </select>
              <button onClick={() => { setNewTopic(true); set('group', '') }}><Icon name="plus" size={14} /> New</button>
            </span>
          )}
        </Field>
        <Field label="Status">
          <select value={p.status} onChange={(e) => set('status', e.target.value as PaperStatus)}>
            {PAPER_STATUS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Started on"><DateInput value={p.start} onChange={(v) => set('start', v)} /></Field>
        {/* Not a <label>, for the same reason as the target below. */}
        <div className="field span">
          <span>People</span>
          <MultiFilter names label="Nobody yet" noun="People" value={p.members} onChange={(v) => set('members', v)}
            options={[...sortMembers(data.members).map((m) => m.name), ...p.members.filter((n) => !data.members.some((m) => m.name === n))].map((n) => ({ value: n, label: n }))} />
        </div>
        {/* Not a <label>: a label would forward stray clicks inside the open list to the toggle button and close it. */}
        <div className="field span">
          <span>Target{researching ? '' : '*'}</span>
          {researching
            ? <p className="muted no-target">None while researching. Set the status to Writing to choose one.</p>
            : <TargetPicker value={p.target} rows={upcoming} today={today} onPick={(r) => set('target', r === 'other' ? { confId: '', label: '', deadline: '', noti: '' } : r ? targetOf(r) : null)} />}
        </div>
        {other && (
          <div className="span other-venue">
            <div className="other-row">
              <Field label="Other venue*"><input value={p.target!.label} placeholder="e.g., KCC 2027, IEEE TPDS" autoFocus={!p.target!.label} onChange={(e) => setOther({ label: e.target.value })} /></Field>
              <Field label="Submission*"><DateInput value={p.target!.deadline} onChange={(v) => setOther({ deadline: v })} /></Field>
              <Field label="Notification"><DateInput value={p.target!.noti} onChange={(v) => setOther({ noti: v })} /></Field>
            </div>
            <small className="muted">Not tracked: shown on the Timeline and in Research only.</small>
            {isDate(p.target!.noti) && isDate(p.target!.deadline) && p.target!.noti < p.target!.deadline && <p className="form-warn">The notification date is before the submission date. Check the dates.</p>}
          </div>
        )}
        {decided && p.target && (
          <Field label="Notification received" span>
            <span className="after-foot">
              <DateInput value={resultOn || today} onChange={setResultOn} />
              <small className="muted">The date the decision was received. An early reject comes before the notification date.</small>
            </span>
          </Field>
        )}
        {p.status === 'submitted' && p.target && <>
          {/* Three equal columns on both lines, and the revision dates are always there (greyed until ticked),
              so ticking the box changes neither the width of a field nor the height of the dialog */}
          <div className="span rev3">
            <label className="check">
              <input type="checkbox" checked={!!p.revision} onChange={(e) => setP((x) => ({ ...x, revision: e.target.checked, revisionOn: e.target.checked ? x.revisionOn || today : undefined }))} />
              In revision
            </label>
            <fieldset className="rev-dates" disabled={!p.revision}>
              <Field label="Revision since"><DateInput value={p.revisionOn ?? ''} onChange={(v) => set('revisionOn', v)} /></Field>
              <Field label="Revision due"><DateInput value={p.revisionDue ?? ''} onChange={(v) => set('revisionDue', v)} /></Field>
            </fieldset>
            {!other && (
              <div className="field">
                <span className="rev-label">Notification
                  {p.resultDue && p.resultDue !== p.target.noti && <button type="button" className="link" onClick={() => set('resultDue', undefined)}>Reset</button>}
                </span>
                <DateInput value={p.resultDue || p.target.noti} onChange={(v) => set('resultDue', v)} />
              </div>
            )}
          </div>
        </>}
        {accepted && p.target && (
          <div className="field span">
            <span>After acceptance</span>
            <div className="after">
              {after.map((a, i) => (
                <span className="after-row" key={i}>
                  <input value={a.label} placeholder="e.g., Camera-ready, Registration, Slides" onChange={(e) => setAfter(after.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                  <DateInput value={a.date} onChange={(v) => setAfter(after.map((x, j) => (j === i ? { ...x, date: v } : x)))} />
                  <button className="ghost" onClick={() => setAfter(after.filter((_, j) => j !== i))} aria-label="Remove date"><Icon name="close" size={14} /></button>
                </span>
              ))}
              <span className="after-foot">
                <button className="ghost add-link" onClick={() => setAfter([...after, { label: '', date: '' }])}><Icon name="plus" size={14} /> Add date</button>
                <small className="muted">Conference starts {confStart ? fmt(confStart) : 'TBD'}</small>
              </span>
            </div>
          </div>
        )}
        <Field label="Notes" span><textarea className="notes" rows={3} value={p.note} onChange={(e) => set('note', e.target.value)} /></Field>
        <Field label="Links" span>
          <div className="links">
            {links.map((l, i) => (
              <span className="combo" key={i}>
                <input value={l} placeholder="e.g., Overleaf, HotCRP, GitHub, slides" onChange={(e) => setLinks(links.map((x, j) => (j === i ? e.target.value : x)))} />
                <button className="ghost" onClick={() => setLinks(links.filter((_, j) => j !== i))} aria-label="Remove link"><Icon name="close" size={14} /></button>
                {/^https?:\/\//.test(l) && <a className="btn" href={l} target="_blank" rel="noreferrer" aria-label="Open link"><Icon name="link" size={14} /></a>}
              </span>
            ))}
            <button className="ghost add-link" onClick={() => setLinks([...links, ''])}><Icon name="plus" size={14} /> Add link</button>
          </div>
        </Field>
      </div>
      {p.history.length > 0 && (
        <div className="next">
          <span className="muted">Submission history</span>
          <ul className="history">
            {p.history.map((h, i) => (
              <li key={i}>
                <span className={`tag res-${h.result}`}>{RESULT_LABEL[h.result]}</span> {h.label} · Submitted {fmt(h.deadline)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <footer>
        {!isNew && <button className="danger" onClick={async () => { if (confirm('Delete this paper and its history?')) { await remove('papers', p.id); onClose() } }}>Delete</button>}
        <span className="grow" />
        <button className="primary" onClick={submit}>Save</button>
      </footer>
    </Modal>
  )
}
export { RESULT_LABEL }

// ---------- pick which paper targets a deadline ----------
/** From a deadline: choose one of our papers to aim at it, or start a new one. */
export function TargetModal({ row, onClose }: { row: Row; onClose: () => void }) {
  const { data, rows, save, today } = useStore()
  const target = targetOf(row)
  // Anything not currently under review or accepted can be pointed at this deadline.
  // Papers already aimed at this very deadline are left out: there is nothing to choose for them.
  const candidates = data.papers.filter((p) => (p.status === 'research' || p.status === 'writing' || p.status === 'rejected') && !aimsAt(p.target, row, rows))
  const assign = async (p: Paper) => {
    const failed = p.status === 'rejected' && p.target && !p.history.some((h) => h.label === p.target!.label && h.deadline === p.target!.deadline)
    await save('papers', {
      ...p,
      history: failed ? [...p.history, { label: p.target!.label, deadline: p.target!.deadline, result: 'rejected', date: today }] : p.history,
      status: 'writing',
      target,
      resultDue: undefined, revision: false, revisionDue: undefined, revisionOn: undefined,
    })
  }
  const groups = [
    { title: 'No target yet', tone: 'free', papers: candidates.filter((p) => !p.target && p.status !== 'rejected') },
    { title: 'Rejected', tone: 'rej', papers: candidates.filter((p) => p.status === 'rejected') },
    { title: 'Aimed at another deadline', tone: 'busy', papers: candidates.filter((p) => !!p.target && p.status !== 'rejected') },
  ].filter((g) => g.papers.length)
  // Moving a paper off the deadline it already has is the rare choice, and that list is the longest: it starts
  // folded, unless it is all there is to choose from.
  const [busyOpen, setBusyOpen] = useState(() => groups.every((g) => g.tone === 'busy'))
  // A click only marks a paper, and several can be marked: nothing changes until Save
  const [picked, setPicked] = useState<string[]>([])
  const chosen = candidates.filter((p) => picked.includes(p.id))
  const saveAll = async () => { for (const p of chosen) await assign(p); onClose() }
  return (
    <Modal title={`Target ${target.label}`} onClose={onClose} wide dirty={picked.length > 0}>
      {/* The two dates at the two ends, and the days under review on the line between them: that is what they are */}
      <div className="tm-when">
        <div>
          <span>Submission</span>
          <p><b className={row.status === 'estimated' ? 'est' : ''}>{fmt(row.deadline)}</b><Countdown deadline={row.deadline} today={today} at={row.at} /></p>
        </div>
        {row.noti ? <p className="tm-span"><span className="days">{diffDays(row.noti, row.deadline)}d <i>review</i></span></p> : <p className="tm-span unknown" />}
        <div>
          <span>Notification</span>
          <p>{row.noti ? <b className={row.status === 'estimated' || row.notiEstimated ? 'est' : ''}>{fmt(row.noti)}</b> : <b className="faint">TBD</b>}</p>
        </div>
      </div>
      <p className="muted">Which papers are going here? Pick one or more, then save.</p>
      <div className="tm-list">
      {groups.map((g) => { const folded = g.tone === 'busy' && !busyOpen; return (
        <div key={g.title} className={`tm-group ${g.tone}` + (folded ? ' folded' : '')}>
          {g.tone === 'busy'
            ? <h3><button type="button" className="tm-fold" aria-expanded={busyOpen} onClick={() => setBusyOpen(!busyOpen)}><Icon name="down" size={13} />{g.title} <span>{g.papers.length}</span></button></h3>
            : <h3>{g.title} <span>{g.papers.length}</span></h3>}
          {!folded && g.papers.map((p) => (
            <button key={p.id} className={'mini' + (picked.includes(p.id) ? ' on' : '')} aria-pressed={picked.includes(p.id)} onClick={() => setPicked((was) => (was.includes(p.id) ? was.filter((x) => x !== p.id) : [...was, p.id]))}>
              <span className="tm-paper">
                <b>{p.title}</b>
                <small className="tm-who">{p.members.length ? p.members.join(', ') : 'Nobody yet'}</small>
              </span>
              {p.target && (p.status === 'rejected'
                ? <span className="tm-from"><i>Rejected at</i><span className="tag">{p.target.label}</span></span>
                : <span className="tm-from"><i>Now at</i><span className="tag">{p.target.label}</span><span className="tm-date">{fmt(p.target.deadline)}</span></span>)}
            </button>
          ))}
        </div>
      ) })}
      </div>
      {candidates.length === 0 && <p className="muted">No papers to choose from. Add one on the Research page first.</p>}
      <footer>
        <span className="grow" />
        <button className="primary" disabled={!chosen.length} onClick={saveAll}>{chosen.length ? `Save (${chosen.length})` : 'Save'}</button>
      </footer>
    </Modal>
  )
}

// ---------- conference detail drawer ----------
export function ConfDrawer({ row, onClose }: { row: Row; onClose: () => void }) {
  const { rows, data, today, guest } = useStore()
  const verify = useVerify()
  const [edit, setEdit] = useState(false)
  const [paper, setPaper] = useState<Paper | null>(null)
  const [pick, setPick] = useState(false)
  const [add, setAdd] = useState<Row | null>(null)
  useEscape(onClose) // a window opened from here is above it, and takes the key first

  // Re-read the row from the store so the drawer reflects edits made from inside it.
  // By its id, which a stored deadline keeps whatever is edited; failing that by the round's name, which a row
  // keeps when its date moves. Never by the date: a side track can close on the main track's day.
  const found = rows.find((r) => r.id === row.id) ?? rows.find((r) => !!row.key && r.key === row.key)
  // The row is gone (its deadline or its conference was deleted from the editor opened here): close, and do not
  // keep showing what no longer exists, from where it could be saved back.
  useEffect(() => { if (!found) onClose() }, [found, onClose])
  const live = found ?? row
  const conf = data.conferences.find((c) => c.id === live.confId) ?? live.conf
  const others = rows.filter((r) => r.confId === conf.id && r.id !== live.id && diffDays(r.deadline, today) > -200)
  // Papers aiming at this very round now, as in the table's Targeting column: being written for it or under review
  // there. Earlier submissions and decided papers are on the Research page.
  const papers = data.papers.filter((p) => (p.status === 'writing' || p.status === 'submitted') && aimsAt(p.target, live, rows))
  // The four dates this site tracks. Anything finer (rebuttal, camera-ready) is on the conference's own page.
  const fixed: { label: string; date: string; main?: boolean; soft?: boolean }[] = [
    { label: 'Abstract', date: live.abstract },
    { label: 'Submission', date: live.deadline, main: true },
    { label: 'Notification', date: live.noti, soft: live.notiEstimated },
    { label: 'Conference', date: live.event },
  ]
  // A notification that is not announced yet still comes before the conference, never after it.
  const order = (s: { label: string; date: string }) =>
    s.date ? s.date + '|1' : s.label === 'Abstract' ? '0' : s.label === 'Notification' ? (live.event || '9998') + '|0' : '9999'
  const steps = fixed.map((s, i) => ({ s, i })).sort((a, b) => order(a.s).localeCompare(order(b.s)) || a.i - b.i).map((x) => x.s)
  // Filled dot = already passed, blue dot = the next date coming up, hollow = later or unknown.
  // The submission is past once it has closed, which in Korea is often a day after its date; the others by date.
  const isPast = (s: { date: string; main?: boolean }) => !!s.date && (s.main ? live.at <= Date.now() : s.date < today)
  const nextStep = steps.find((s) => s.date && !isPast(s))
  return (
    <div className="drawer-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-label={`${conf.acronym} details`}>
        <header>
          <div>
            <h2>{rowLabel(live)} <small>{live.year}</small></h2>
            <p className="fullname">{conf.name}</p>
          </div>
          <button className="ghost" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </header>

        <div className="tags">
          <Rank conf={conf} />
          {conf.area && <span className="tag">{conf.area}</span>}
          {conf.blind && <span className="tag">{conf.blind}-blind</span>}
          <span className="tags-break" />
          <span className="tag"><Place location={live.location} /></span>
          {!guest && <span className="tag"><span className="muted" style={{ marginRight: 5 }}>Owner</span>{conf.owner || 'Unassigned'}</span>}
        </div>

        <ol className="steps">
          {steps.map((s) => (
            <li key={s.label + s.date} className={(s === nextStep ? 'upnext' : isPast(s) ? 'done' : '')}>
              <span>{s.label}</span>
              <b className={s.date && (live.status === 'estimated' || s.soft) ? 'est' : ''}>{fmt(s.date) || (s.label === 'Abstract' ? '–' : 'TBD')}</b>
              {s.main && <Countdown deadline={live.deadline} today={today} at={live.at} assumed={!live.exact} quiet />}
              {s.main && !live.exact && live.at > Date.now() && <small className="muted when">{live.tz && !live.time ? `Closing time not stated, only the zone (${/^UTC-12$/i.test(live.tz) ? 'AoE' : live.tz}). 23:59 assumed.` : 'Closing time not stated. 23:59 AoE assumed.'}</small>}
              {s.main && live.time && live.tz && (
                <small className="muted when">{live.time} {/^UTC-12$/i.test(live.tz) ? 'AoE' : live.tz}{toKST(live.deadline, live.time, live.tz) && <> = <b>{toKST(live.deadline, live.time, live.tz)} KST</b></>}</small>
              )}
              {s.label === 'Notification' && live.noti && <small className="muted">{diffDays(live.noti, live.deadline)} days of review</small>}
              {s.soft && s.date && live.status !== 'estimated' && <small className="muted when">Not announced yet. Estimated from last year.</small>}
            </li>
          ))}
        </ol>

        <section className="trust">
          <div className="trust-head">
            <StatusBadge row={live} />
          </div>
          <p className="muted">
            {live.added && <>Added by hand. Never updated automatically.<br /></>}
            {live.status === 'verified' && <>{live.added ? 'Saved' : 'Verified'}{live.checkedBy ? ` by ${live.checkedBy}` : ''} on {fmt(live.checkedAt) || 'an unknown date'}.</>}
            {live.status === 'auto' && <>Collected on {fmt(live.checkedAt)} from {(live.sources ?? [live.source]).map((s) => (s === 'site' ? 'the conference site' : s)).join(' and ')}.<br />Not verified by a person yet.</>}
            {live.status === 'estimated' && <>Estimated from the previous edition's dates.<br />Updated automatically once announced.</>}
          </p>
          {!guest && live.autoDiff && (
            <p className="diff">
              The conference site now shows{' '}
              {diffParts(live).map((p, i, all) => <span key={p.label} className="nw">{p.label.toLowerCase()} <b>{p.value}</b>{i < all.length - 1 ? ', ' : '.'}</span>)}
            </p>
          )}
          <div className="acts">
            {live.url && <a className="btn" href={siteUrl(live.url)} target="_blank" rel="noreferrer">Open site <Icon name="link" size={13} /></a>}
            {!guest && live.status !== 'verified' && live.status !== 'estimated' && <button className="primary" onClick={() => verify(live)}><Icon name="check" size={14} /> Looks right</button>}
            {!guest && <button onClick={() => setEdit(true)}><Icon name="edit" size={14} /> Edit</button>}
          </div>
        </section>

        {!guest && <section>
          <h3>Papers</h3>
          {papers.length === 0 && <p className="nobody">Nobody is targeting <b>{rowLabel(live)}</b> yet.</p>}
          {papers.map((p) => (
            <button key={p.id} className="mini dr-paper" onClick={() => setPaper(p)}>
              <i className={`sdot ps-${p.status}`} />
              <span><b>{p.title}</b><small>{p.members.length ? p.members.join(', ') : 'Nobody yet'}</small></span>
            </button>
          ))}
          {live.at > Date.now() && <button onClick={() => setPick(true)}><Icon name="plus" size={14} /> Target</button>}
        </section>}

        {(others.length > 0 || !guest) && (
          <section>
            <h3>Other deadlines</h3>
            <ul className="others">
              {others.map((r) => (
                <li key={r.id}>
                  <span>{rowLabel(r)} <small className="muted">{r.year}</small></span>
                  <span className={r.status === 'estimated' ? 'est' : ''}>{fmt(r.deadline)}</span>
                  <Countdown deadline={r.deadline} today={today} />
                </li>
              ))}
            </ul>
            {/* The main track's dates are collected; this is for a short-paper or poster track someone submits to */}
            {!guest && (
              <button className="add-dl"
                onClick={() => setAdd(blankRow(conf, live.year, { event: live.event, location: live.location, url: live.url, added: true }))}><Icon name="plus" size={14} /> Add a side track</button>
            )}
          </section>
        )}
        {live.note && <section><h3>Note</h3><p>{live.note}</p></section>}
      </aside>
      {edit && <DeadlineModal row={live} onClose={() => setEdit(false)} />}
      {add && <DeadlineModal row={add} onClose={() => setAdd(null)} />}
      {paper && <PaperModal paper={paper} isNew={!data.papers.some((p) => p.id === paper.id)} onClose={() => setPaper(null)} />}
      {pick && <TargetModal row={live} onClose={() => setPick(false)} />}
    </div>
  )
}
