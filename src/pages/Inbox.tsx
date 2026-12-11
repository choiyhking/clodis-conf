import { useState, type ReactNode } from 'react'
import { diffParts, fmt, rowLabel, siteUrl } from '../logic'
import { useStore } from '../store'
import type { Row } from '../types'
import { ConfDrawer, DeadlineModal, Icon, useVerify } from '../ui'

/** What waits for a person: collected dates to confirm, and verified dates that changed. */
export default function Inbox() {
  const { rows, today, me } = useStore()
  const verify = useVerify()
  const [mine, setMine] = useState(!!me)
  const [edit, setEdit] = useState<Row | null>(null)
  const [open, setOpen] = useState<Row | null>(null)
  const ok = (owner: string) => !mine || !me || owner === me
  const now = Date.now()
  const future = rows.filter((r) => r.at > now && ok(r.conf.owner)) // open by the closing moment, as on the Deadlines page

  const changed = rows.filter((r) => r.autoDiff && ok(r.conf.owner))
  const autos = future.filter((r) => r.status === 'auto')

  // Each line: what it is on the left, the one or two things you can do on the right. The section it sits in
  // already says its status, and the owner is only named when the list is not narrowed to your own.
  const item = (r: Row, actions: ReactNode, extra?: ReactNode) => (
    <li key={r.id}>
      <div className="it-main">
        <div className="it-head">
          <button className="link it-title" onClick={() => setOpen(r)}>{rowLabel(r)} <small className="muted">{r.year}</small></button>
          {r.url && <a className="it-site" href={siteUrl(r.url)} target="_blank" rel="noreferrer" title="Open conference site" aria-label="Open conference site"><Icon name="link" size={13} /></a>}
        </div>
        <div className="it-dates">
          <span className="kv"><i>Abstract</i> {fmt(r.abstract) || <span className="faint none">–</span>}</span>
          <span className="kv"><i>Submission</i> <span className={r.status === 'estimated' ? 'est' : ''}>{fmt(r.deadline)}</span></span>
          <span className="kv"><i>Notification</i> {fmt(r.noti) || 'TBD'}</span>
          {!(mine && me) && r.conf.owner && <span className="kv"><i>Owner</i> {r.conf.owner}</span>}
        </div>
        {extra}
      </div>
      <div className="acts">{actions}</div>
    </li>
  )
  const Section = ({ title, hint, n, children }: { title: string; hint: string; n: number; children: ReactNode }) => (
    <div className="inbox-sec">
      <h2>{title} <span className={'count' + (n ? '' : ' zero')}>{n}</span></h2>
      <p className="muted">{hint}</p>
      {n === 0 ? <p className="card empty">Nothing here.</p> : <ul className="card ilist">{children}</ul>}
    </div>
  )

  return (
    <section className="inbox">
      <header className="page-head">
        <div>
          <h1>Inbox</h1>
        </div>
        <button className={'toggle' + (mine ? ' on' : '')} onClick={() => setMine(!mine)} disabled={!me} aria-pressed={mine}
          title={me ? '' : 'Pick who you are in the sidebar first'}>
          Only mine{me ? ` (${me})` : ''}
        </button>
      </header>

      <Section title="Changed" n={changed.length} hint="A verified date differs from the one collected now. Accept the new date, or keep yours.">
        {changed.map((r) => item(r, <>
          <button className="primary" onClick={() => verify(r, { deadline: r.autoDiff!.deadline, abstract: r.autoDiff!.abstract || r.abstract, noti: r.autoDiff!.noti || r.noti, ...(r.autoDiff!.clock ? { time: r.autoDiff!.time, tz: r.autoDiff!.tz || 'AoE' } : {}) })}>Accept new</button>
          <button onClick={() => verify(r)}>Keep mine</button>
          <button onClick={() => setEdit(r)}>Edit</button>
        </>, <div className="diff">{r.autoDiff!.source === 'site' ? 'The conference site' : 'ccfddl'} now shows: {diffParts(r).map((p, i) => <span key={p.label}>{i > 0 && ' · '}{p.label} <b>{p.value}</b></span>)}</div>))}
      </Section>

      <Section title="New dates to verify" n={autos.length} hint="Upcoming deadlines collected automatically. They stay Auto on the Deadlines page until someone checks them.">
        {autos.map((r) => item(r, <>
          <button className="primary" onClick={() => verify(r)}><Icon name="check" size={14} /> Looks right</button>
          <button onClick={() => setEdit(r)}>Edit</button>
        </>))}
      </Section>

      {edit && <DeadlineModal row={edit} onClose={() => setEdit(null)} />}
      {open && <ConfDrawer row={open} onClose={() => setOpen(null)} />}
    </section>
  )
}
