import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  PAPER_STATUS, STATUS_LABEL, autoSig, countdown, diffDays, diffParts, flagOf, fmt, fmtShort, initials, isDate, paperLinks, paperOwnDates, rowLabel,
  settleStatus, sortMembers, timeLeft, toKST, uid,
} from './logic'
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
  const { data, me } = useStore()
  if (!name) return null
  const unknown = name === '?'
  const role = data.members.find((x) => x.name === name)?.role
  // Everyone is the same quiet grey; only your own name carries the accent colour, so "mine" stands out.
  const cls = unknown ? ' none' : name === me ? ' self' : ''
  const title = unknown ? 'Not selected' : role ? `${name} · ${role}` : name
  if (dot) return <i className={'who-dot' + cls} title={title} />
  const n = name.trim()
  const fits = /[가-힣]/.test(n) ? n.length <= 4 : n.length <= 8
  return (
    <span className={'avatar' + cls} title={title} style={{ height: size, fontSize: Math.min(13, Math.max(10.5, size * 0.5)) }}>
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
      {conf.kiise ? <span className={`pill kiise-${conf.kiise}`} title={`KIISE rank ${conf.kiise}${conf.kiise === 'S' ? ' (top)' : ''}`}>{conf.kiise}</span> : <span className="pill none" title="Not on the KIISE list" />}
      {conf.bk ? <span className={`pill bk bk-${conf.bk}`} title={`BK21 IF ${conf.bk} of 4`}>{conf.bk}</span> : <span className="pill none" title="Not on the BK21 list" />}
    </span>
  )
}

export function AreaTag({ area }: { area: string }) {
  return area ? <span className="area">{area}</span> : null
}

export function Place({ location }: { location: string }) {
  if (!location) return <span className="muted">TBD</span>
  const flag = flagOf(location)
  return (
    <span className="place" title={location}>
      {flag && <span className="flag">{flag}</span>}
      {location}
    </span>
  )
}

/**
 * Time left. Pass `at` (a row's exact closing moment) when there is one; plain dates fall back to whole days.
 * `assumed` adds a small ? when the closing time wasn't stated and 23:59 AoE was assumed.
 */
export function Countdown({ deadline, today, at, assumed }: { deadline: string; today: string; at?: number; assumed?: boolean }) {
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
      <span className={'cd-wrap' + (assumed && open ? ' assumed' : '')}
        title={assumed ? `No closing time was given, so 23:59 AoE is assumed (${kst} KST). Check the conference site.` : `Closes ${kst} KST`}>
        <span className={`cd ${t.tone}`}>{t.text}</span>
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
  const title = changed
    ? `${row.autoDiff!.source === 'site' ? 'The conference site' : 'ccfddl'} now shows ${diffParts(row).map((p) => `${p.label.toLowerCase()} ${fmt(p.value)}`).join(', ')}. Settle it in the Inbox`
    : row.status === 'verified'
      ? `Verified${row.checkedBy ? ` by ${row.checkedBy}` : ''} on ${fmt(row.checkedAt) || 'unknown date'}`
      : row.status === 'auto'
        ? `Collected automatically from ${(row.sources ?? [row.source]).join(' + ')}. Not yet verified by the owner`
        : row.derivedFrom
          ? `Not announced yet. Projected from last year's deadline (${fmt(row.derivedFrom)})`
          : 'Not announced yet. Expected date'
  return (
    <span className={`status st-${changed ? 'changed' : row.status}`} title={title}>
      <i />
      {changed ? 'Changed' : STATUS_LABEL[row.status]}
    </span>
  )
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="ghost" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </header>
        {children}
      </div>
    </div>
  )
}

export function Field({ label, children, span }: { label: string; children: ReactNode; span?: boolean }) {
  return (
    <label className={'field' + (span ? ' span' : '')}>
      <span>{label}</span>
      {children}
    </label>
  )
}

/**
 * A date typed as YYYY-MM-DD, with a button that opens the browser's calendar. A plain date input would show
 * its placeholder in the browser's own language, which is not English for everyone.
 */
export function DateInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  const pick = useRef<HTMLInputElement>(null)
  useEffect(() => setText(value), [value])
  const tidy = (s: string) => {
    const m = s.trim().match(/^(\d{4})[-./ ]?(\d{1,2})[-./ ]?(\d{1,2})$/)
    return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : ''
  }
  return (
    <span className="date-in">
      <input type="text" inputMode="numeric" placeholder="YYYY-MM-DD" value={text}
        onChange={(e) => { const s = e.target.value; setText(s); if (!s.trim()) onChange(''); else if (isDate(s.trim())) onChange(s.trim()) }}
        onBlur={() => { if (!text.trim()) return; const t = tidy(text); if (t && isDate(t)) { onChange(t); setText(t) } else setText(value) }} />
      <button type="button" aria-label="Open calendar" title="Open calendar" onClick={() => pick.current?.showPicker?.()}><Icon name="calendar" size={14} /></button>
      <input ref={pick} className="date-pick" type="date" tabIndex={-1} aria-hidden value={value} onChange={(e) => onChange(e.target.value)} />
    </span>
  )
}

export function toDeadline(r: Row): Deadline {
  const { conf: _c, virtual: _v, derivedFrom: _d, autoDiff: _a, sources: _s, evidence: _e, at: _at, exact: _x, more: _m, ...d } = r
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
      autoSig: r.autoDiff ? r.autoDiff.sig : r.autoSig,
    })
}

// ---------- deadline editor ----------
export function DeadlineModal({ row, onClose }: { row: Row; onClose: () => void }) {
  const { save, remove, me, today, data } = useStore()
  const [d, setD] = useState<Deadline>(() => toDeadline(row))
  const [editConf, setEditConf] = useState(false) // the conference itself (name, rank, area, owner) is rarely changed: one link away
  const conf = data.conferences.find((x) => x.id === row.confId) ?? row.conf
  const set = (k: keyof Deadline, v: string | number) => setD((p) => ({ ...p, [k]: v }))
  // The round's other dates. They start as what was collected (or what a person saved before) and are
  // stored only once someone changes them here; until then the list keeps following the collection.
  const [others, setOthers] = useState<{ label: string; date: string; end: string }[]>(() => (row.more ?? []).map((m) => ({ label: m.label, date: m.date, end: m.end ?? '' })))
  const [othersTouched, setOthersTouched] = useState(false)
  const editOthers = (next: typeof others) => { setOthers(next); setOthersTouched(true) }
  const date = (k: 'abstract' | 'deadline' | 'noti' | 'event', label: string) => (
    <Field label={label}>
      <DateInput value={d[k]} onChange={(v) => set(k, v)} />
    </Field>
  )
  const applyAuto = () =>
    row.autoDiff &&
    setD((p) => ({ ...p, abstract: row.autoDiff!.abstract || p.abstract, deadline: row.autoDiff!.deadline, noti: row.autoDiff!.noti || p.noti }))
  // Dates that are out of order are almost always a typo, but saving is still allowed.
  const odd = [
    d.abstract && d.deadline && d.abstract > d.deadline && 'The abstract date is after the submission deadline.',
    d.noti && d.deadline && d.noti < d.deadline && 'The notification date is before the submission deadline.',
    d.event && d.event < (d.noti || d.deadline) && `The conference starts before the ${d.noti ? 'notification date' : 'submission deadline'}.`,
  ].filter(Boolean) as string[]
  const submit = async () => {
    if (!isDate(d.deadline)) return alert('A submission deadline is required.')
    await save('deadlines', {
      ...d,
      status: 'verified',
      notiEstimated: false,
      checkedAt: today,
      checkedBy: me || d.checkedBy,
      source: row.status === 'verified' ? d.source : 'manual',
      autoSig: row.autoDiff ? row.autoDiff.sig : d.autoSig,
      extra: othersTouched
        ? others.filter((m) => m.label.trim() && isDate(m.date)).map((m) => ({ label: m.label.trim(), date: m.date, ...(isDate(m.end) && m.end > m.date ? { end: m.end } : {}) })).sort((a, b) => a.date.localeCompare(b.date))
        : d.extra,
      time: d.time || '',
      tz: d.time ? d.tz || 'AoE' : '',
    })
    onClose()
  }
  return (
    <Modal title={`Dates for ${rowLabel(row)}`} onClose={onClose}>
      <p className="muted">
        Saving marks these dates as <b>Verified</b>{me ? ` by ${me}` : ''}. Check them against the conference site first.
      </p>
      {row.autoDiff && (
        <div className="notice">
          <span>
            Collected: {diffParts(row).map((p) => <span key={p.label} className="pair">{p.label.toLowerCase()} <b>{fmt(p.value)}</b></span>)}
          </span>
          <button onClick={applyAuto}>Use these</button>
        </div>
      )}
      {d.url && <p><a href={d.url} target="_blank" rel="noreferrer">Open conference site <Icon name="link" size={13} /></a></p>}
      <div className="grid">
        {date('abstract', 'Abstract')}
        {date('deadline', 'Submission *')}
        <Field label="Closing time (empty: 23:59 AoE)">
          <div className="time-tz">
            <input type="time" value={d.time ?? ''} onChange={(e) => set('time', e.target.value)} />
            <select value={d.time ? d.tz || 'AoE' : ''} disabled={!d.time} onChange={(e) => set('tz', e.target.value)}>
              {!d.time && <option value="">AoE</option>}
              {[...new Set(['AoE', 'UTC', 'PT', 'ET', 'CET', 'KST', ...(d.tz ? [d.tz] : [])])].map((z) => <option key={z}>{z}</option>)}
            </select>
          </div>
        </Field>
        {date('noti', 'Notification')}
        {date('event', 'Conference starts')}
        <Field label="Edition (year)"><input type="number" value={d.year} onChange={(e) => set('year', Number(e.target.value))} /></Field>
        <Field label="Round or track (e.g., 1/2, Short Paper)"><input value={d.round} onChange={(e) => set('round', e.target.value)} /></Field>
        <Field label="Location"><input value={d.location} onChange={(e) => set('location', e.target.value)} placeholder="City, Country" /></Field>
        <Field label="URL"><input value={d.url} onChange={(e) => set('url', e.target.value)} /></Field>
        <Field label="Note" span><input value={d.note} onChange={(e) => set('note', e.target.value)} /></Field>
        <div className="field span">
          <span>Other dates (rebuttal, early notification, camera-ready)</span>
          <div className="after">
            {others.map((m, i) => (
              <span className="after-row period" key={i}>
                <input value={m.label} placeholder="e.g., Rebuttal" aria-label="Name" onChange={(e) => editOthers(others.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <DateInput value={m.date} onChange={(v) => editOthers(others.map((x, j) => (j === i ? { ...x, date: v } : x)))} />
                <DateInput value={m.end} onChange={(v) => editOthers(others.map((x, j) => (j === i ? { ...x, end: v } : x)))} />
                <button className="ghost" onClick={() => editOthers(others.filter((_, j) => j !== i))} aria-label="Remove date"><Icon name="close" size={14} /></button>
              </span>
            ))}
            <span className="after-foot">
              <button className="ghost add-link" onClick={() => editOthers([...others, { label: '', date: '', end: '' }])}><Icon name="plus" size={14} /> Add date</button>
              <small className="muted">The second date is the last day of a period. Leave it empty for a single day.</small>
            </span>
          </div>
        </div>
      </div>
      {odd.length > 0 && <p className="form-warn">{odd.join(' ')} Check the dates.</p>}
      <footer>
        {!row.virtual && (
          <button className="danger" onClick={async () => { if (confirm('Delete this deadline?')) { await remove('deadlines', row.id); onClose() } }}>Delete</button>
        )}
        <span className="grow" />
        <button onClick={onClose}>Cancel</button>
        <button className="primary" onClick={submit}>Save as verified</button>
      </footer>
      <p className="muted conf-link">Name, rank, area or owner of {conf.acronym}: <button type="button" className="link" onClick={() => setEditConf(true)}>Edit conference</button></p>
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

export function ConfModal({ conf, onClose }: { conf: Conf | null; onClose: () => void }) {
  const { save, remove, data, auto, today } = useStore()
  const [first, setFirst] = useState<Row | null>(null)
  const [c, setC] = useState<Conf>(() => conf ?? { id: '', acronym: '', name: '', area: '', kiise: '', bk: null, blind: 'Double', owner: '', ccfddl: '' })
  const [grades, setGrades] = useState<Record<string, { kiise?: string; bk?: number }>>({})
  useEffect(() => {
    fetch('./data/grades.json').then((r) => r.json()).then(setGrades).catch(() => {})
  }, [])
  const set = <K extends keyof Conf>(k: K, v: Conf[K]) => setC((p) => ({ ...p, [k]: v }))
  const slug = (s: string) => s.toLowerCase().replace(/&/g, 'n').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

  const areas = useMemo(() => [...new Set(data.conferences.map((x) => x.area).filter(Boolean))].sort(), [data.conferences])
  const [newArea, setNewArea] = useState(false)

  // Conferences the collector already knows. Picking one links it, so its dates arrive on their own.
  const catalog = useMemo(() => Object.entries(auto?.ccfddl ?? {}).map(([key, v]) => ({ key, title: v.title })), [auto])
  const q = c.acronym.trim().toLowerCase()
  const linked = catalog.find((x) => x.key === c.ccfddl)
  const matches = !conf && q.length >= 2 && !linked ? catalog.filter((x) => x.title.toLowerCase().includes(q)).slice(0, 6) : []
  const dup = !conf && !!q && data.conferences.some((x) => x.id === slug(c.acronym))
  const link = (x: { key: string; title: string }) => {
    const g = grades[slug(x.title)]
    setC((p) => ({ ...p, acronym: x.title, ccfddl: x.key, kiise: g?.kiise ?? p.kiise, bk: g?.bk ?? p.bk }))
  }

  const submit = async () => {
    if (!c.acronym.trim()) return alert('An acronym is required.')
    const id = conf?.id ?? slug(c.acronym)
    if (!conf && data.conferences.some((x) => x.id === id)) return alert('This conference is already tracked.')
    const saved = { ...c, acronym: c.acronym.trim(), id }
    await save('conferences', saved)
    // A conference the collector does not know has no dates, and without one it would not show in the table.
    // So its first deadline is asked for right away.
    if (!conf && !saved.ccfddl) {
      return setFirst({
        id: uid(), confId: id, conf: saved, year: Number(today.slice(0, 4)) + 1, round: '', abstract: '', deadline: '', noti: '', event: '', location: '', url: '',
        status: 'estimated', checkedAt: '', checkedBy: '', source: 'manual', note: '', virtual: true, at: 0, exact: false,
      })
    }
    onClose()
  }
  if (first) return <DeadlineModal row={first} onClose={onClose} />

  return (
    <Modal title={conf ? `Edit ${conf.acronym}` : 'Track a conference'} onClose={onClose}>
      <div className="grid conf-form">
        <div className="field span">
          <span>Acronym *</span>
          <input value={c.acronym} onChange={(e) => setC((p) => ({ ...p, acronym: e.target.value, ccfddl: conf ? p.ccfddl : '' }))} autoFocus={!conf} placeholder="e.g., SIGMOD, or SIGMOD (short) for a side track" />
          {matches.length > 0 && (
            <ul className="suggest">
              {matches.map((x) => (
                <li key={x.key}>
                  <button type="button" onClick={() => link(x)}><b>{x.title}</b> <span className="muted">{x.key.split('/')[0]}</span> <small className="muted">dates collected automatically</small></button>
                </li>
              ))}
            </ul>
          )}
          <small className={'collect ' + (linked ? 'on' : '')}>
            {dup
              ? <><i className="dot warn" /> {c.acronym.trim()} is already tracked. Open it from the Deadlines table to edit it.</>
              : linked
              ? <><i className="dot ok" /> Dates are collected automatically ({linked.key}). <button type="button" className="link" onClick={() => set('ccfddl', '')}>Unlink</button></>
              : <><i className="dot" /> Not linked to the collector. {conf ? 'Dates for this one are entered by hand.' : 'You will enter its dates in the next step.'}</>}
          </small>
        </div>
        <Field label="Full name" span><input value={c.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g., ACM SIGMOD International Conference on Management of Data" /></Field>

        <Field label="Area">
          {newArea || areas.length === 0 ? (
            <span className="combo">
              <input value={c.area} onChange={(e) => set('area', e.target.value)} placeholder="Name the new area" autoFocus={newArea} />
              {areas.length > 0 && <button type="button" onClick={() => { setNewArea(false); set('area', '') }}>Cancel</button>}
            </span>
          ) : (
            <span className="combo">
              <select value={c.area} onChange={(e) => set('area', e.target.value)}>
                <option value="">Not set</option>
                {areas.map((a) => <option key={a}>{a}</option>)}
              </select>
              <button type="button" onClick={() => { setNewArea(true); set('area', '') }}><Icon name="plus" size={14} /> New</button>
            </span>
          )}
        </Field>
        <Field label="Owner">
          <select value={c.owner} onChange={(e) => set('owner', e.target.value)}>
            <option value="">Unassigned</option>
            {sortMembers(data.members).map((m) => <option key={m.id}>{m.name}</option>)}
          </select>
        </Field>

        <div className="field">
          <span>KIISE rank</span>
          <Choice value={c.kiise} onChange={(v) => set('kiise', v)} options={[{ value: '', label: 'None' }, { value: 'A', label: 'A' }, { value: 'S', label: 'S', title: 'Top tier' }]} />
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
            if (!confirm(`Delete ${conf.acronym} and all of its deadlines?`)) return
            for (const d of data.deadlines.filter((x) => x.confId === conf.id)) await remove('deadlines', d.id)
            await remove('conferences', conf.id)
            onClose()
          }}>Delete conference</button>
        )}
        <span className="grow" />
        <button onClick={onClose}>Cancel</button>
        <button className="primary" onClick={submit}>{conf ? 'Save' : linked ? 'Track' : 'Next: dates'}</button>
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
  // Just the count: which values are ticked is spelled out in the chips above the table.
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
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])
  const same = (r: Row) => !!value && r.confId === value.confId && r.deadline === value.deadline
  const current = rows.find(same)
  const list = rows.filter((r) => !q || `${rowLabel(r)} ${r.conf.name}`.toLowerCase().includes(q.toLowerCase()))
  const choose = (r: Row | null | 'other') => { onPick(r); setOpen(false); setQ('') }
  return (
    <div className="tp" ref={ref} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } }}>
      <button type="button" className="tp-btn" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open}>
        {value ? (
          <>
            <b>{value.label || (value.confId ? '' : 'Other venue')}</b>
            <span className={'tp-date' + (current?.status === 'estimated' ? ' est' : '')}>{value.deadline}</span>
            {current ? <Countdown deadline={current.deadline} today={today} at={current.at} /> : value.confId ? <span className="cd closed">Closed</span> : <span className="muted">Not tracked</span>}
          </>
        ) : <span className="muted">Not decided</span>}
        <Icon name="down" size={14} />
      </button>
      {open && (
        <div className="tp-pop">
          <input autoFocus type="search" placeholder="Search conferences" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul role="listbox">
            <li><button type="button" className="tp-item" onClick={() => choose(null)}><span className="muted">Not decided</span></button></li>
            <li><button type="button" className={'tp-item' + (value && !value.confId ? ' on' : '')} onClick={() => choose('other')}><span>Other venue <span className="muted">(journal, domestic conference: type the name and dates)</span></span></button></li>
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
  target: row ? { confId: row.confId, label: rowLabel(row), deadline: row.deadline, noti: row.noti } : null,
  history: [],
  note: '',
  link: '',
})
const RESULT_LABEL = { accepted: 'Accepted', rejected: 'Rejected', withdrawn: 'Withdrawn' } as const

export function PaperModal({ paper, isNew, onClose }: { paper: Paper; isNew?: boolean; onClose: () => void }) {
  const { save, remove, data, rows, today } = useStore()
  const [p, setP] = useState<Paper>(paper)
  // Choosing or clearing a target moves the paper between Researching and In progress by itself.
  // A new target is a new attempt: what was true of the last review (its own result date, a revision) goes.
  const set = <K extends keyof Paper>(k: K, v: Paper[K]) => setP((x) => (k === 'target' ? settleStatus({ ...x, [k]: v, resultDue: undefined, revision: false, revisionDue: undefined, revisionOn: undefined }) : { ...x, [k]: v }))
  const topics = useMemo(() => [...new Set(data.papers.map((x) => x.group).filter(Boolean))].sort(), [data.papers])
  const [newTopic, setNewTopic] = useState(() => !!paper.group && !data.papers.some((x) => x.id !== paper.id && x.group === paper.group) && !data.papers.some((x) => x.group === paper.group))
  const upcoming = useMemo(() => rows.filter((r) => r.deadline >= today), [rows, today])
  const keyOf = (r: { confId: string; deadline: string }) => `${r.confId}|${r.deadline}`
  const targetKey = p.target ? keyOf(p.target) : ''
  const toTarget = (r: Row) => ({ confId: r.confId, label: rowLabel(r), deadline: r.deadline, noti: r.noti })
  // A venue that is not tracked: its name and dates are typed here. Editing them is not a new attempt.
  const other = !!p.target && !p.target.confId
  const setOther = (v: Partial<PaperTarget>) => setP((x) => ({ ...x, target: { ...x.target!, ...v } }))
  const sameAttempt = (x: Paper) => x.history.some((h) => h.label === x.target!.label && h.deadline === x.target!.deadline)
  const links = paperLinks(p)
  const setLinks = (v: string[]) => setP((x) => ({ ...x, links: v, link: '' }))
  // Dates after acceptance: camera-ready and anything the authors add. Until someone edits them they are the
  // conference's collected dates after the result, or an empty Camera-ready line. Lines without a date are not saved.
  const targetRow = p.target ? rows.find((r) => r.confId === p.target!.confId && r.deadline === p.target!.deadline) : undefined
  const [afterTouched, setAfterTouched] = useState(false)
  const accepted = p.status === 'accepted'
  const suggested = accepted ? [{ label: 'Camera-ready', date: '' }] : []
  const own = accepted && (afterTouched || !!p.after?.length) // the authors keep their own list; otherwise it follows the conference
  const after = own ? p.after ?? [] : suggested
  const setAfter = (v: { label: string; date: string }[]) => { setAfterTouched(true); setP((x) => ({ ...x, after: v })) }
  // The day the result actually arrived: an early reject comes before the notification date, a decision on a
  // revision after it. Kept on the attempt's history entry.
  const attempt = p.target ? p.history.find((h) => h.label === p.target!.label && h.deadline === p.target!.deadline) : undefined
  const [resultOn, setResultOn] = useState(attempt?.date ?? '')
  const decided = p.status === 'accepted' || p.status === 'rejected'
  const confStart = p.target ? (rows.find((r) => r.confId === p.target!.confId && r.deadline === p.target!.deadline) ?? rows.find((r) => r.confId === p.target!.confId && r.year === Number(p.target!.label.match(/20\d\d/)?.[0])))?.event ?? '' : ''
  const submit = async () => {
    if (!p.title.trim()) return alert('Give the paper a working title.')
    if (other && (!p.target!.label.trim() || !isDate(p.target!.deadline))) return alert('The other venue needs a name and a submission date.')
    let history = p.history
    if (decided && p.target) {
      const on = isDate(resultOn) ? resultOn : today
      history = sameAttempt(p)
        ? history.map((h) => (h.label === p.target!.label && h.deadline === p.target!.deadline ? { ...h, result: p.status as 'accepted' | 'rejected', date: on } : h))
        : [...history, { label: p.target.label, deadline: p.target.deadline, result: p.status as 'accepted' | 'rejected', date: on }]
    }
    // The record of results is not edited by hand. Only a result marked by mistake goes: putting the paper back
    // to writing or under review at the same venue takes that attempt's entry with it.
    if (!decided && p.target) history = history.filter((h) => !(h.label === p.target!.label && h.deadline === p.target!.deadline))
    // What belongs to a review in progress is kept only while the paper is under review.
    const reviewing = p.status === 'submitted' && !!p.target
    const due = reviewing && isDate(p.resultDue ?? '') && p.resultDue !== p.target!.noti ? p.resultDue : undefined
    await save('papers', {
      ...p, history, links: links.map((l) => l.trim()).filter(Boolean), link: '',
      after: (own ? after : []).filter((a) => a.label.trim() && isDate(a.date)).map((a) => ({ label: a.label.trim(), date: a.date })),
      resultDue: due, revision: reviewing && !!p.revision, revisionDue: reviewing && p.revision && isDate(p.revisionDue ?? '') ? p.revisionDue : undefined, revisionOn: reviewing && p.revision && isDate(p.revisionOn ?? '') ? p.revisionOn : undefined,
    })
    onClose()
  }
  return (
    <Modal title={isNew ? 'New paper' : 'Edit paper'} onClose={onClose} wide>
      <div className="grid">
        <Field label="Working title *" span>
          <input value={p.title} onChange={(e) => set('title', e.target.value)} autoFocus={isNew} placeholder="e.g., LLM-seccomp" />
        </Field>
        <Field label="Research topic" span>
          {newTopic || topics.length === 0 ? (
            <span className="combo">
              <input value={p.group} onChange={(e) => set('group', e.target.value)} placeholder="Name the new topic" autoFocus={newTopic} />
              {topics.length > 0 && <button onClick={() => { setNewTopic(false); set('group', '') }} title="Back to the list of existing topics">Cancel</button>}
            </span>
          ) : (
            <span className="combo">
              <select value={p.group} onChange={(e) => set('group', e.target.value)}>
                <option value="">No topic</option>
                {topics.map((g) => <option key={g}>{g}</option>)}
              </select>
              <button onClick={() => { setNewTopic(true); set('group', '') }} title="Create a new topic"><Icon name="plus" size={14} /> New</button>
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
          <span>Target deadline</span>
          <TargetPicker value={p.target} rows={upcoming} today={today} onPick={(r) => set('target', r === 'other' ? { confId: '', label: '', deadline: '', noti: '' } : r ? toTarget(r) : null)} />
        </div>
        {other && (
          <div className="field span">
            <span>Other venue</span>
            <div className="after">
              <span className="other-row">
                <input value={p.target!.label} placeholder="e.g., KCC 2027, IEEE TPDS" aria-label="Venue name" autoFocus={!p.target!.label} onChange={(e) => setOther({ label: e.target.value })} />
                <small className="muted">submission</small><DateInput value={p.target!.deadline} onChange={(v) => setOther({ deadline: v })} />
                <small className="muted">result</small><DateInput value={p.target!.noti} onChange={(v) => setOther({ noti: v })} />
              </span>
              <small className="muted">Not tracked: it appears on the Timeline and in Research only. Submission is the day it is or was sent; leave the result empty if unknown.</small>
            </div>
          </div>
        )}
        {decided && p.target && (
          <Field label="Result received" span>
            <span className="after-foot">
              <DateInput value={resultOn || today} onChange={setResultOn} />
              <small className="muted">The day the decision arrived. Notification is {p.target.noti ? fmt(p.target.noti) : 'TBD'}; an early reject comes sooner.</small>
            </span>
          </Field>
        )}
        {p.status === 'submitted' && p.target && (
          <div className="field span">
            <span>Review</span>
            <div className="after">
              <span className="after-foot">
                <label className={'chip pick' + (p.revision ? ' on' : '')}>
                  <input type="checkbox" checked={!!p.revision} onChange={(e) => setP((x) => ({ ...x, revision: e.target.checked, revisionOn: e.target.checked ? x.revisionOn || today : undefined }))} /> In revision
                </label>
                {p.revision && <>
                  <small className="muted">from</small><DateInput value={p.revisionOn ?? ''} onChange={(v) => set('revisionOn', v)} />
                  <small className="muted">due</small><DateInput value={p.revisionDue ?? ''} onChange={(v) => set('revisionDue', v)} />
                </>}
              </span>
              {!other && <span className="after-foot">
                <small className="muted">Result expected</small>
                <DateInput value={p.resultDue || p.target.noti} onChange={(v) => set('resultDue', v)} />
                <small className="muted">
                  {p.resultDue && p.resultDue !== p.target.noti
                    ? <>For this paper only. The conference's notification stays {p.target.noti ? fmt(p.target.noti) : 'TBD'}. <button type="button" className="link" onClick={() => set('resultDue', undefined)}>Reset</button></>
                    : 'The conference\'s notification. Change it for this paper only, e.g. the final decision on a revision.'}
                </small>
              </span>}
            </div>
          </div>
        )}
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
                <small className="muted">Conference starts {confStart ? fmt(confStart) : 'TBD'}, taken from the conference.</small>
              </span>
            </div>
          </div>
        )}
        <Field label="Notes" span><textarea className="notes" rows={3} value={p.note} onChange={(e) => set('note', e.target.value)} placeholder="e.g., what is still missing before submission" /></Field>
        <Field label="Links" span>
          <div className="links">
            {links.map((l, i) => (
              <span className="combo" key={i}>
                <input value={l} placeholder="e.g., the Overleaf project, code repository or slides (https://…)" onChange={(e) => setLinks(links.map((x, j) => (j === i ? e.target.value : x)))} />
                {/^https?:\/\//.test(l) && <a className="btn" href={l} target="_blank" rel="noreferrer" title="Open"><Icon name="link" size={14} /></a>}
                <button className="ghost" onClick={() => setLinks(links.filter((_, j) => j !== i))} aria-label="Remove link"><Icon name="close" size={14} /></button>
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
                <span className={`tag res-${h.result}`}>{RESULT_LABEL[h.result]}</span> {h.label} · submitted {fmt(h.deadline)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <footer>
        {!isNew && <button className="danger" onClick={async () => { if (confirm('Delete this paper and its history?')) { await remove('papers', p.id); onClose() } }}>Delete</button>}
        <span className="grow" />
        <button onClick={onClose}>Cancel</button>
        <button className="primary" onClick={submit}>Save</button>
      </footer>
    </Modal>
  )
}
export { RESULT_LABEL }

// ---------- pick which paper targets a deadline ----------
/** From a deadline: choose one of our papers to aim at it, or start a new one. */
export function TargetModal({ row, onClose }: { row: Row; onClose: () => void }) {
  const { data, save, me, today } = useStore()
  const [fresh, setFresh] = useState<Paper | null>(null)
  const target = { confId: row.confId, label: rowLabel(row), deadline: row.deadline, noti: row.noti }
  // Anything not currently under review or accepted can be pointed at this deadline.
  // Papers already aimed at this very deadline are left out: there is nothing to choose for them.
  const candidates = data.papers.filter((p) => (p.status === 'research' || p.status === 'writing' || p.status === 'rejected') && !(p.target?.confId === row.confId && p.target.deadline === row.deadline))
  const assign = async (p: Paper) => {
    const failed = p.status === 'rejected' && p.target && !p.history.some((h) => h.label === p.target!.label && h.deadline === p.target!.deadline)
    await save('papers', {
      ...p,
      history: failed ? [...p.history, { label: p.target!.label, deadline: p.target!.deadline, result: 'rejected', date: today }] : p.history,
      status: 'writing',
      target,
      resultDue: undefined, revision: false, revisionDue: undefined, revisionOn: undefined,
    })
    onClose()
  }
  if (fresh) return <PaperModal paper={fresh} isNew onClose={onClose} />
  const groups = [
    { title: 'No target yet', hint: 'Free to take this deadline', tone: 'free', papers: candidates.filter((p) => !p.target && p.status !== 'rejected') },
    { title: 'Rejected', hint: 'Needs a new venue', tone: 'free', papers: candidates.filter((p) => p.status === 'rejected') },
    { title: 'Aimed at another deadline', hint: 'Choosing one moves it here', tone: 'busy', papers: candidates.filter((p) => !!p.target && p.status !== 'rejected') },
  ].filter((g) => g.papers.length)
  return (
    <Modal title={`Target ${target.label}`} onClose={onClose}>
      <div className="tm-when">
        <span>Deadline</span>
        <b className={row.status === 'estimated' ? 'est' : ''}>{fmt(row.deadline)}</b>
        <Countdown deadline={row.deadline} today={today} at={row.at} />
        {row.noti && <span className="muted">Notification <b>{fmt(row.noti)}</b></span>}
      </div>
      <p className="muted">Which paper is going here?</p>
      {groups.map((g) => (
        <div key={g.title} className={`tm-group ${g.tone}`}>
          <h3>{g.title} <span>{g.papers.length}</span>{g.hint && <small>{g.hint}</small>}</h3>
          {g.papers.map((p) => (
            <button key={p.id} className="mini" onClick={() => assign(p)}>
              <b title={p.members.join(', ')}>{p.title}</b>
              {p.target && <span className="muted">{p.status === 'rejected' ? <>was <b>{p.target.label}</b></> : <>now <b>{p.target.label}</b> · {fmt(p.target.deadline)}</>}</span>}
            </button>
          ))}
        </div>
      ))}
      {candidates.length === 0 && <p className="muted">No other papers to choose from. Add ongoing work on the Research page, or start one here.</p>}
      <footer>
        <button onClick={() => setFresh(newPaper(me, today, row))}><Icon name="plus" size={14} /> New paper</button>
        <span className="grow" />
        <button onClick={onClose}>Cancel</button>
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
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && !edit && !paper && !pick && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose, edit, paper, pick])

  // Re-read the row from the store so the drawer reflects edits made from inside it.
  const live = rows.find((r) => r.confId === row.confId && r.deadline === row.deadline) ?? rows.find((r) => r.id === row.id) ?? row
  const conf = data.conferences.find((c) => c.id === live.confId) ?? live.conf
  const others = rows.filter((r) => r.confId === conf.id && r.id !== live.id && diffDays(r.deadline, today) > -200)
  const papers = data.papers.filter((p) => p.target?.confId === conf.id || p.history.some((h) => h.label.startsWith(conf.acronym)))
  // The three dates of the table and the conference itself, with every other collected date (rebuttal,
  // early notification…) slotted in by date. Those extras are shown as the source names them.
  const fixed: { label: string; date: string; end?: string; main?: boolean; soft?: boolean; extra?: boolean }[] = [
    { label: 'Abstract', date: live.abstract },
    { label: 'Submission', date: live.deadline, main: true },
    { label: 'Notification', date: live.noti, soft: live.notiEstimated },
    { label: 'Conference', date: live.event },
  ]
  const taken = new Set(fixed.map((s) => s.date))
  const extras: typeof fixed = (live.more ?? []).filter((m) => !taken.has(m.date)).map((m) => ({ label: m.label, date: m.date, end: m.end, extra: true }))
  // A notification that is not announced yet still comes before the conference, never after it.
  const order = (s: { label: string; date: string }) =>
    s.date ? s.date + '|1' : s.label === 'Abstract' ? '0' : s.label === 'Notification' ? (live.event || '9998') + '|0' : '9999'
  const steps = [...fixed, ...extras].map((s, i) => ({ s, i })).sort((a, b) => order(a.s).localeCompare(order(b.s)) || a.i - b.i).map((x) => x.s)
  // Filled dot = already passed, blue dot = the next date coming up, hollow = later or unknown.
  const nextStep = steps.find((s) => s.date && s.date >= today)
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
          <span className="tag"><Place location={live.location} /></span>
        </div>

        <ol className="steps">
          {steps.map((s) => (
            <li key={s.label + s.date} className={(s === nextStep ? 'upnext' : s.date && s.date < today ? 'done' : '') + (s.extra ? ' extra' : '')} title={s === nextStep ? 'Next date coming up' : s.date && s.date < today ? 'Passed' : ''}>
              <span>{s.label}</span>
              <b className={!s.extra && (live.status === 'estimated' || s.soft) ? 'est' : ''} title={s.date && !s.extra && (live.status === 'estimated' || s.soft) ? 'Estimated: not announced yet, projected from the previous edition' : undefined}>{fmt(s.date) || (s.label === 'Abstract' ? '–' : 'TBD')}{s.end && s.end !== s.date ? ` to ${fmt(s.end)}` : ''}</b>
              {s.extra && s.date >= today && <small className="muted">{countdown(s.date, today)}</small>}
              {s.main && <Countdown deadline={live.deadline} today={today} at={live.at} assumed={!live.exact} />}
              {s.main && !live.exact && live.at > Date.now() && <small className="muted when">Closing time not stated. 23:59 AoE assumed.</small>}
              {s.main && live.time && live.tz && (
                <small className="muted when">{live.time} {/^UTC-12$/i.test(live.tz) ? 'AoE' : live.tz}{toKST(live.deadline, live.time, live.tz) && <> = <b>{toKST(live.deadline, live.time, live.tz)} KST</b></>}</small>
              )}
              {s.label === 'Notification' && live.noti && <small className="muted">{diffDays(live.noti, live.deadline)} days of review</small>}
              {s.soft && s.date && live.status !== 'estimated' && <small className="muted when">Not announced yet. Estimated from last year.</small>}
            </li>
          ))}
        </ol>
        {extras.length > 0 && !live.extra && <p className="muted steps-note">Dates other than the main four are collected automatically. Correct them with Edit.</p>}

        <section className="trust">
          <div className="trust-head">
            <StatusBadge row={live} />
          </div>
          <p className="muted">
            {live.status === 'verified' && <>Verified{live.checkedBy ? ` by ${live.checkedBy}` : ''} on {fmt(live.checkedAt) || 'an unknown date'}.</>}
            {live.status === 'auto' && <>Collected on {fmt(live.checkedAt)} from {(live.sources ?? [live.source]).map((s) => (s === 'site' ? 'the conference site' : s)).join(' and ')}. Not verified by a person yet.</>}
            {live.status === 'estimated' && <>This edition's dates aren't out yet. Showing last year's{live.derivedFrom ? ` (${fmt(live.derivedFrom)})` : ''} shifted by a year; they'll be replaced automatically once announced.</>}
          </p>
          {!guest && live.autoDiff && (
            <p className="diff">
              {live.autoDiff.source === 'site' ? 'The conference site' : 'ccfddl'} now shows{' '}
              {diffParts(live).map((p, i, all) => <span key={p.label} className="nw">{p.label.toLowerCase()} <b>{fmt(p.value)}</b>{i < all.length - 1 ? ', ' : '.'}</span>)}
            </p>
          )}
          <div className="acts">
            {live.url && <a className="btn" href={live.url} target="_blank" rel="noreferrer">Open site <Icon name="link" size={13} /></a>}
            {!guest && live.status !== 'verified' && live.status !== 'estimated' && <button className="primary" onClick={() => verify(live)}><Icon name="check" size={14} /> Looks right</button>}
            {!guest && <button onClick={() => setEdit(true)}><Icon name="edit" size={14} /> {live.status === 'estimated' ? 'Enter real dates' : 'Edit'}</button>}
          </div>
        </section>

        {!guest && <section>
          <h3>Owner</h3>
          <p className="owner">{conf.owner ? <Avatar name={conf.owner} whole /> : <span className="muted">Unassigned</span>}</p>
        </section>}

        {!guest && <section>
          <h3>Papers</h3>
          {papers.length === 0 && <p className="nobody">Nobody is targeting <b>{rowLabel(live)}</b> yet.</p>}
          {papers.map((p) => (
            <button key={p.id} className="mini" onClick={() => setPaper(p)}>
              <i className={`sdot ps-${p.status}`} /> <b title={p.members.join(', ')}>{p.title}</b>
              <span className="muted">{p.target?.confId === conf.id ? p.target.label : 'Earlier attempt'}</span>
            </button>
          ))}
          {live.deadline >= today && <button onClick={() => setPick(true)}><Icon name="plus" size={14} /> Target</button>}
        </section>}

        {others.length > 0 && (
          <section>
            <h3>Other rounds &amp; editions</h3>
            <ul className="others">
              {others.map((r) => (
                <li key={r.id}>
                  <span>{rowLabel(r)} <small className="muted">{r.year}</small></span>
                  <span className={r.status === 'estimated' ? 'est' : ''}>{fmt(r.deadline)}</span>
                  <Countdown deadline={r.deadline} today={today} />
                </li>
              ))}
            </ul>
          </section>
        )}
        {live.note && <section><h3>Note</h3><p>{live.note}</p></section>}
      </aside>
      {edit && <DeadlineModal row={live} onClose={() => setEdit(false)} />}
      {paper && <PaperModal paper={paper} isNew={!data.papers.some((p) => p.id === paper.id)} onClose={() => setPaper(null)} />}
      {pick && <TargetModal row={live} onClose={() => setPick(false)} />}
    </div>
  )
}
