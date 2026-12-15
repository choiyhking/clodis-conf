import { useEffect, useMemo, useRef, useState } from 'react'
import { PAPER_STATUS, countdown, diffDays, fmt, nextStepOf, resultDueOf, rowOfTarget, sortBoard, sortMembers, targetLeft, topicsOf } from '../logic'
import { useStore } from '../store'
import type { Paper } from '../types'
import { Avatar, Avatars, Icon, Modal, PaperModal, RESULT_LABEL, newPaper, useDirty } from '../ui'

type Kind = 'research' | 'writing' | 'review' | 'rej' | 'acc'
const KINDS: { key: Kind; label: string }[] = [
  { key: 'research', label: 'Researching' }, { key: 'writing', label: 'Writing' }, { key: 'review', label: 'Under review' },
  { key: 'rej', label: 'Rejected' }, { key: 'acc', label: 'Accepted' },
]

/**
 * The research topics: their order, their names, new ones, and those to take away. A topic is the name its papers
 * carry, so a new name goes onto every one of them, and a topic taken away leaves its papers without one. The order
 * is the one the topics are listed in everywhere.
 */
function TopicsModal({ topics, onSaved, onClose }: { topics: string[]; onSaved: (to: Map<string, string>) => void; onClose: () => void }) {
  const { data, retopic } = useStore()
  type Line = { key: number; from: string; to: string; gone: boolean } // from '': a topic added here
  const [list, setList] = useState<Line[]>(() => topics.map((from, key) => ({ key, from, to: from, gone: false })))
  const dirty = useDirty(list)
  const set = (key: number, more: Partial<Line>) => setList(list.map((x) => (x.key === key ? { ...x, ...more } : x)))
  // A line is dragged by its handle to where it should stand: while the handle is held, the line takes the place of
  // whichever line the pointer is over. The arrow keys move it too, for a keyboard.
  const [held, setHeld] = useState<number | null>(null)
  const ul = useRef<HTMLUListElement>(null)
  const place = (key: number, at: number) => setList((l) => {
    const from = l.findIndex((x) => x.key === key)
    if (from < 0 || at < 0 || at >= l.length || at === from) return l
    const next = l.filter((x) => x.key !== key)
    next.splice(at, 0, l[from])
    return next
  })
  // The pointer is followed on the window, not on the handle: a line moved down is put back into the page lower
  // down, and a handle that was holding the pointer lets go of it when that happens.
  useEffect(() => {
    if (held == null) return
    const move = (e: PointerEvent) => {
      const lines = [...(ul.current?.children ?? [])].map((li) => li.getBoundingClientRect())
      const at = lines.findIndex((r) => e.clientY < r.bottom)
      place(held, at < 0 ? lines.length - 1 : at)
    }
    const drop = () => setHeld(null)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', drop)
    window.addEventListener('pointercancel', drop)
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', drop); window.removeEventListener('pointercancel', drop) }
  }, [held])
  const add = () => setList([...list, { key: Math.max(-1, ...list.map((x) => x.key)) + 1, from: '', to: '', gone: false }])
  // A name another topic already has cannot be saved, and the line says why. Only the very same name counts:
  // "db" beside "DB" is another topic.
  const kept = list.filter((x) => !x.gone && x.to.trim())
  const taken = (x: Line) => !x.gone && x.to !== x.from && kept.some((y) => y.key !== x.key && y.to.trim() === x.to.trim())
  const changes = list.filter((x) => x.from).map((x) => ({ from: x.from, to: x.gone ? '' : x.to.trim() })).filter((c) => c.from !== c.to)
  const blank = list.some((x) => !x.gone && !x.to.trim())
  const submit = async () => {
    await retopic(kept.map((x) => x.to.trim()), changes)
    onSaved(new Map(changes.map((c) => [c.from, c.to])))
    onClose()
  }
  return (
    <Modal title="Research topics" onClose={onClose} dirty={dirty}>
      <ul className={'topic-list' + (held != null ? ' dragging' : '')} ref={ul}>
        {list.map((x, i) => {
          const n = x.from ? data.papers.filter((p) => p.group === x.from).length : 0
          return (
            <li key={x.key} className={(x.gone ? 'gone' : '') + (!x.gone && x.to !== x.from ? ' changed' : '') + (held === x.key ? ' held' : '')}>
              <button className="ghost grip" aria-label={`Move ${x.to || 'the new topic'}: drag, or use the arrow keys`}
                onPointerDown={(e) => { e.preventDefault(); setHeld(x.key) }}
                onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); place(x.key, i + (e.key === 'ArrowUp' ? -1 : 1)) } }}>
                <Icon name="grip" size={16} />
              </button>
              <input value={x.to} disabled={x.gone} autoFocus={!x.from && !x.to} placeholder="Name the new topic" aria-label={x.from ? `Name of ${x.from}` : 'Name of the new topic'} onChange={(e) => set(x.key, { to: e.target.value })} />
              <small className="muted">{n} paper{n === 1 ? '' : 's'}</small>
              {x.gone
                ? <button className="ghost" onClick={() => set(x.key, { gone: false })}>Undo</button>
                // A topic added here and not saved yet is simply taken off the list again
                : <button className="ghost del" aria-label={`Remove ${x.from || 'the new topic'}`} onClick={() => (x.from ? set(x.key, { gone: true }) : setList(list.filter((y) => y.key !== x.key)))}><Icon name="close" size={14} /></button>}
              {taken(x) && <em className="warn">This topic already exists</em>}
            </li>
          )
        })}
      </ul>
      <footer>
        <button onClick={add}><Icon name="plus" size={14} /> New</button>
        <span className="grow" />
        <button className="primary" disabled={!dirty || blank || list.some(taken)} onClick={submit}>Save</button>
      </footer>
    </Modal>
  )
}

export default function Research() {
  const { data, rows, today, me } = useStore()
  const [paper, setPaper] = useState<Paper | null>(null)
  const [who, setWho] = useState('')
  // The People table opens a list: one column's papers for a member, or all of them from the member's name.
  const [list, setList] = useState<{ name: string; kind: Kind | '' } | null>(null)
  /** What a number in the People table counts: papers by status, or results from the submission history. */
  const listed = (name: string, kind: Kind) => {
    const mine = data.papers.filter((p) => p.members.includes(name))
    if (kind === 'rej' || kind === 'acc') {
      return mine.flatMap((p) => p.history.filter((h) => h.result === (kind === 'acc' ? 'accepted' : 'rejected')).map((h) => ({ p, note: `${h.label} · Submitted ${fmt(h.deadline)}` })))
        .sort((a, b) => b.note.localeCompare(a.note))
    }
    return mine.filter((p) => p.status === (kind === 'review' ? 'submitted' : kind)).map((p) => ({
      p,
      // The same words as on the board: Submission for the deadline ahead, Notification for the answer awaited.
      // A paper still being researched usually has no venue yet, and says so.
      note: !p.target ? 'No target yet'
        : kind === 'research' ? p.target.label
        : kind === 'writing' ? `${p.target.label} · Submission ${p.target.deadline ? `${fmt(p.target.deadline)} (${targetLeft(p.target, rows, Date.now())})` : 'TBD'}`
        : `${p.target.label}${p.revision ? ' · In revision' : ''} · Notification ${resultDueOf(p) ? `${fmt(resultDueOf(p))} (${countdown(resultDueOf(p), today)})` : 'TBD'}`,
    }))
  }
  // The board can be narrowed to one research topic ('-' stands for papers without one)
  const [picked, setTopic] = useState('')
  const [editTopics, setEditTopics] = useState(false)
  const topics = topicsOf(data)
  // The topic picked may be gone (its last paper deleted or moved): the board then shows everything again, as the box says.
  const topic = (picked === '-' ? data.papers.some((p) => !p.group) : topics.includes(picked)) ? picked : ''
  const papers = data.papers.filter((p) => (!who || p.members.includes(who)) && (!topic || (topic === '-' ? !p.group : p.group === topic)))
  const cols = PAPER_STATUS
  /** The site of the round a paper is aimed at, or failing that the conference's nearest round that has one. */
  const siteOf = (t: NonNullable<Paper['target']>) => {
    const mine = rows.filter((r) => r.confId === t.confId && r.url)
    const own = rowOfTarget(t, rows)
    return (own?.url ? own : mine.sort((a, b) => Math.abs(diffDays(a.deadline, t.deadline)) - Math.abs(diffDays(b.deadline, t.deadline)))[0])?.url ?? ''
  }
  const open = (e: { stopPropagation: () => void }, url: string) => { e.stopPropagation(); window.open(url, '_blank', 'noopener') }

  const people = useMemo(
    () =>
      sortMembers(data.members).map((m) => {
        const mine = data.papers.filter((p) => p.members.includes(m.name))
        const hist = mine.flatMap((p) => p.history)
        return {
          m,
          research: mine.filter((p) => p.status === 'research').length,
          writing: mine.filter((p) => p.status === 'writing').length,
          review: mine.filter((p) => p.status === 'submitted').length,
          acc: hist.filter((h) => h.result === 'accepted').length,
          rej: hist.filter((h) => h.result === 'rejected').length,
        }
      }),
    [data, today],
  )
  const log = data.papers
    .flatMap((p) => p.history.map((h) => ({ ...h, title: p.title, members: p.members })))
    .sort((a, b) => b.deadline.localeCompare(a.deadline))

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>Research</h1>
        </div>
      </header>

      <div className="filters">
        <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person">
          <option value="">Everyone</option>{sortMembers(data.members).map((m) => <option key={m.id}>{m.name}</option>)}
        </select>
        {topics.length > 0 && (
          <select value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Research topic">
            <option value="">All topics</option>{topics.map((g) => <option key={g}>{g}</option>)}
            {data.papers.some((p) => !p.group) && <option value="-">No topic</option>}
          </select>
        )}
        {<button className="topic-edit" onClick={() => setEditTopics(true)}><Icon name="edit" size={14} /> Edit topics</button>}
        <button className="primary" onClick={() => setPaper(newPaper(me, today))}><Icon name="plus" size={14} /> New paper</button>
      </div>

      <div className="board" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(190px, 1fr))` }}>
        {cols.map((s) => {
          const list = sortBoard(papers.filter((p) => p.status === s.key), s.key, today)
          return (
            <div className="col" key={s.key}>
              <h3><i className={`sdot ps-${s.key}`} /> {s.label} <span className="muted">{list.length}</span></h3>
              {list.map((p) => (
                <button className="pcard" key={p.id} onClick={() => setPaper(p)}>
                  <b>{p.title}</b>
                  {p.group && <span className="tag">{p.group}</span>}
                  {p.target && (
                    <span className="pc-target">
                      <span className="pc-venue">
                      {siteOf(p.target)
                        ? <b className="pc-site" role="link" tabIndex={0}
                            onClick={(e) => open(e, siteOf(p.target!))}
                            onKeyDown={(e) => { if (e.key === 'Enter') open(e, siteOf(p.target!)) }}>{p.target.label}</b>
                        : <b>{p.target.label}</b>}
                      {s.key === 'submitted' && p.revision && <span className="tag rev-tag">In revision</span>}
                      </span>
                      {/* the one date that matters at this stage, always with its label */}
                      {s.key === 'writing' && <small><i>Submission</i> {p.target.deadline ? <>{fmt(p.target.deadline)} ({targetLeft(p.target, rows, Date.now())})</> : 'TBD'}</small>}
                      {/* in revision: the revision's own deadline comes before the result */}
                      {s.key === 'submitted' && nextStepOf(p, today) && <small><i>{nextStepOf(p, today)!.label}</i> {fmt(nextStepOf(p, today)!.date)} ({countdown(nextStepOf(p, today)!.date, today)})</small>}
                      {s.key === 'submitted' && (
                        <small><i>Notification</i> {resultDueOf(p) ? <>{fmt(resultDueOf(p))} ({countdown(resultDueOf(p), today)})</> : 'TBD'}</small>
                      )}
                    </span>
                  )}
                  <span className="pc-foot">
                    {p.members.length ? <Avatars names={p.members} /> : <small className="muted nobody-yet">Nobody yet</small>}
                  </span>
                </button>
              ))}
              {list.length === 0 && <p className="col-empty muted">—</p>}
            </div>
          )
        })}
      </div>

      <div className="two">
        <div>
          <h2>People</h2>
          <div className="card ppl-card">
            <table className="plain ppl">
              <thead><tr><th>Member</th><th>Researching</th><th>Writing</th><th>Under review</th><th>Rejected</th><th>Accepted</th></tr></thead>
              <tbody>
                {people.map(({ m, ...n }) => (
                  <tr key={m.id}>
                    <td><span className="person"><button className="ppl-name" onClick={() => setList({ name: m.name, kind: '' })}><Avatar name={m.name} whole /></button> <small className="muted">{m.role || 'Unassigned'}</small></span></td>
                    {KINDS.map((k) => (
                      <td key={k.key}>
                        {n[k.key] ? <button className="ppl-n" onClick={() => setList({ name: m.name, kind: k.key })}>{n[k.key]}</button> : <span className="muted">–</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="log-col">
          <h2>Submission log</h2>
          <div className="card log-card">
            {log.length === 0 ? (
              <p className="empty">Results appear here when a paper is marked Rejected or Accepted.</p>
            ) : (
              <table className="plain">
                <thead><tr><th>Submitted</th><th>Venue</th><th>Paper</th><th>People</th><th>Result</th></tr></thead>
                <tbody>
                  {log.map((h, i) => (
                    <tr key={i}>
                      <td>{fmt(h.deadline)}</td><td>{h.label}</td><td>{h.title}</td><td><Avatars names={h.members} /></td>
                      <td><span className={`tag res-${h.result}`}>{RESULT_LABEL[h.result]}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
      {list && (
        <Modal title={list.kind ? `${list.name}: ${KINDS.find((k) => k.key === list.kind)!.label}` : list.name} onClose={() => setList(null)}>
          {KINDS.filter((k) => !list.kind || k.key === list.kind).map((k) => {
            const items = listed(list.name, k.key)
            if (!items.length && !list.kind) return null
            return (
              <div className="ppl-sec" key={k.key}>
                {!list.kind && <h4>{k.label} <span className="ppl-count">{items.length}</span></h4>}
                {items.map(({ p, note }, i) => (
                  <button className="ppl-item" key={p.id + i} onClick={() => { setList(null); setPaper(p) }}>
                    <b>{p.title}</b>
                    {note && <small className="muted">{note}</small>}
                  </button>
                ))}
              </div>
            )
          })}
          {!list.kind && KINDS.every((k) => !listed(list.name, k.key).length) && <p className="muted">No papers yet.</p>}
        </Modal>
      )}
      {editTopics && <TopicsModal topics={topics} onClose={() => setEditTopics(false)} onSaved={(to) => { if (to.has(picked)) setTopic(to.get(picked)!) }} />}
      {paper && <PaperModal paper={paper} isNew={!data.papers.some((p) => p.id === paper.id)} onClose={() => setPaper(null)} />}
    </section>
  )
}
