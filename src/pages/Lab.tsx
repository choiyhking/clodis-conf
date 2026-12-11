import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { demoData, demoSignIn, isDemo, withSampleRoles } from '../demo'
import { blankRow, fmt, obsoleteDeadlines, ownsConfs, readBackup, roleRank, sortMembers, uid } from '../logic'
import { LOG_SHOWN, MODE, loadPublicCopy, signInGoogle, supabase, useStore } from '../store'
import { ROLES, type Conf, type Member, type Role, type Row as DeadlineRow } from '../types'
import { Avatar, ConfModal, DeadlineModal, Icon, Modal } from '../ui'

/** One line of a settings card: what it is on the left, what you can do on the right. */
const Row = ({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) => (
  <div className="set-row">
    <div className="set-text"><b>{title}</b><p className="muted">{children}</p></div>
    {actions && <div className="set-acts">{actions}</div>}
  </div>
)

/** Who may sign in: the address the admin listed for a member, whether it has signed in yet, and admin rights. */
export type SignIn = { email: string; seen: boolean; admin: boolean }
// Local mode has no accounts. Its sign-in list is a rehearsal of the shared site's, kept in this browser:
// the same lines and buttons, so the Admin area can be tried out, but nobody signs in with it.
const LS_SIGNIN = 'labconf:signin'
const readLocal = (): Record<string, SignIn> => { try { return JSON.parse(localStorage.getItem(LS_SIGNIN) ?? '{}') } catch { return {} } }
const writeLocal = (x: Record<string, SignIn>) => localStorage.setItem(LS_SIGNIN, JSON.stringify(x))

// The roles the sample data gave to members who had none, by member id: taken back when the sample is removed.
const LS_DEMO_ROLES = 'labconf:demo-roles'

type Draft = { name: string; role: Role; email: string }
/** One member's line in the Admin area. What is typed stays on the page until the one Save button is pressed. */
function MemberRow({ m, d, withEmail, changed, onChange, onEnter, children }: { m: Member; d: Draft; withEmail: boolean; changed: boolean; onChange: (d: Draft) => void; onEnter: () => void; children: ReactNode }) {
  const enter = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') onEnter() }
  return (
    <li className={changed ? 'changed' : ''}>
      <input className="m-name" value={d.name} aria-label="Name" onChange={(e) => onChange({ ...d, name: e.target.value })} onKeyDown={enter} />
      <select value={d.role} onChange={(e) => onChange({ ...d, role: e.target.value as Role })} aria-label="Role">
        {ROLES.map((r) => <option key={r}>{r}</option>)}<option value="">Unassigned</option>
      </select>
      {withEmail && <input type="email" value={d.email} aria-label={`E-mail of ${m.name}`} onChange={(e) => onChange({ ...d, email: e.target.value })} onKeyDown={enter} />}
      {children}
    </li>
  )
}

export default function Lab() {
  const { data, rows, today, save, remove, replaceAll, session, access, google, locked, me, setMe } = useStore()
  // Read by what follows (the member lines' drafts), so these come first.
  const manage = MODE === 'local' || access === 'admin'
  const local = MODE === 'local'
  const withEmail = local || (!!supabase && access === 'admin') // shared mode: the real list. Local mode: a rehearsal of it
  // Who may sign in with Google: member id → the address the admin listed, and whether it has signed in yet.
  const [emails, setEmails] = useState<Record<string, SignIn>>({})
  const [errs, setErrs] = useState<Record<string, string>>({}) // member id → why its last save was refused
  const fail = (id: string, text: string) => setErrs((e) => ({ ...e, [id]: text }))
  // The reason a save was refused stays for a few seconds, long enough to read, then goes by itself.
  useEffect(() => {
    if (!Object.keys(errs).length) return
    const t = setTimeout(() => setErrs({}), 5000)
    return () => clearTimeout(t)
  }, [errs])
  const loadAdmin = async () => {
    if (local) return setEmails(readLocal())
    if (!supabase || access !== 'admin') return
    const { data: list } = await supabase.rpc('member_emails')
    setEmails(Object.fromEntries(((list ?? []) as { member_id: string; email: string; seen: boolean; admin: boolean }[]).map((x) => [x.member_id, { email: x.email, seen: x.seen, admin: !!x.admin }])))
  }
  useEffect(() => { void loadAdmin() }, [access])
  /** Write one member's address ('' takes it off the list) or admin right; returns what went wrong, if anything. */
  const putEmail = async (id: string, value: string): Promise<string> => {
    if (!local) return (await supabase!.rpc('set_member_email', { p_member: id, p_email: value })).error?.message ?? ''
    const all = readLocal()
    if (value) all[id] = { email: value, seen: false, admin: all[id]?.admin ?? false } // a new address has not signed in yet
    else delete all[id]
    writeLocal(all)
    return ''
  }
  const putAdmin = async (id: string, on: boolean): Promise<string> => {
    if (!local) return (await supabase!.rpc('set_member_admin', { p_member: id, p_admin: on })).error?.message ?? ''
    const all = readLocal()
    if (all[id]) all[id].admin = on
    writeLocal(all)
    return ''
  }
  /** Save a member's Google address; an empty box takes them off the list, which signs them out for good. */
  const setEmail = async (m: Member, typed: string) => {
    const value = typed.trim().toLowerCase()
    const before = emails[m.id]?.email ?? ''
    if (value === before) return
    if (!value && own(m)) return fail(m.id, 'You cannot take yourself off the list.')
    if (!value && !confirm(`Take ${m.name} off the list? They can no longer sign in. Nobody else is affected.`)) return
    const error = await putEmail(m.id, value)
    if (error) fail(m.id, error) // a save that worked says nothing: the line loses its tint
    void loadAdmin()
  }
  /** Give a member the admin's rights (they use them with their Google sign-in), or take them back. */
  const setAdmin = async (m: Member, on: boolean) => {
    if (on ? !confirm(`Make ${m.name} an admin? They can then add and remove members and admins.`) : !confirm(`Take admin rights from ${m.name}?`)) return
    const error = await putAdmin(m.id, on)
    if (error) fail(m.id, error)
    void loadAdmin()
  }
  /** Removing a member also takes their address off the list (the database refuses it anyway once the member is gone). */
  // The line of the member who is signed in: removing it, or its address, would shut them out of their own site.
  // In local mode that is whoever "Pick your name" says this browser acts as.
  const own = (m: Member) => (locked || local) && !!me && m.name === me
  const removeMember = async (m: Member) => {
    if (own(m)) return
    // What really happens to their conferences: shared out again among the students who are left, or left without an owner
    const owned = data.conferences.filter((c) => c.owner === m.name).length
    const others = data.members.some((x) => x.id !== m.id && ownsConfs(x))
    const confs = !owned ? '' : ` Their ${owned} conference${owned > 1 ? 's' : ''} ${others ? `${owned > 1 ? 'are' : 'is'} shared out among the other students.` : `${owned > 1 ? 'are' : 'is'} left without an owner.`}`
    if (!confirm(`Remove ${m.name}? Their papers keep the name.${confs}${supabase ? ' They can no longer sign in.' : ''}`)) return
    await remove('members', m.id)
    if (withEmail) { await putEmail(m.id, ''); void loadAdmin() }
  }
  const [name, setName] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [showOld, setShowOld] = useState(false)
  // Conferences with no row in the Deadlines table (no deadline stored, none collected): this is the one place
  // they can still be opened from, to give them a date or to delete them.
  const dateless = data.conferences.filter((c) => !rows.some((r) => r.confId === c.id)).sort((a, b) => a.acronym.localeCompare(b.acronym))
  const [showDateless, setShowDateless] = useState(false)
  const [editConf, setEditConf] = useState<Conf | null>(null)
  const [firstDate, setFirstDate] = useState<DeadlineRow | null>(null)
  // The new member's role: '' while nothing is picked (the box then shows a greyed "Role"), 'none' for "Unassigned".
  const [role, setRole] = useState<Role | 'none'>('')
  /** A new member comes with the e-mail they will sign in with. */
  const canAdd = !!name.trim() && /^\S+@\S+\.\S+$/.test(newEmail.trim())
  const file = useRef<HTMLInputElement>(null)

  const add = async () => {
    if (!canAdd) return
    if (data.members.some((m) => m.name === name.trim())) return alert('Someone with that name already exists.')
    const id = uid(), address = newEmail.trim().toLowerCase()
    await save('members', { id, name: name.trim(), role: role === 'none' ? '' : role })
    setName('')
    setRole('')
    setNewEmail('')
    // The address goes with the new member; if the database refuses it, the member is there and the reason shows on their line.
    if (address && withEmail) {
      const error = await putEmail(id, address)
      if (error) fail(id, error)
      void loadAdmin()
    }
  }
  // Edits to the member lines wait here, by member id, until Save.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const stored = (m: Member): Draft => ({ name: m.name, role: m.role, email: emails[m.id]?.email ?? '' })
  const isChanged = (m: Member) => {
    const d = drafts[m.id], was = stored(m)
    return !!d && !!d.name.trim() && (d.name.trim() !== was.name || d.role !== was.role || (withEmail && d.email.trim().toLowerCase() !== was.email))
  }
  const changedMembers = data.members.filter(isChanged)
  /**
   * Save on the member lines: names, roles and Google addresses together, only when pressed.
   * Names are how conferences and papers refer to people, so a rename has to follow them everywhere. All the renames
   * of one save are applied together: each conference, deadline and paper is written once, with every new name in
   * it. Done one member at a time, the second rename would write a shared paper back with the first one's old name.
   */
  const saveAll = async () => {
    const todo = changedMembers.map((m) => [m, drafts[m.id]] as const)
    setDrafts({})
    const names = new Map<string, string>() // old name → new name
    for (const [m, d] of todo) {
      const next = d.name.trim()
      if (!next || next === m.name) continue
      if (data.members.some((x) => x.name === next) || [...names.values()].includes(next)) { alert(`Someone named ${next} already exists.`); continue }
      names.set(m.name, next)
    }
    const to = (n: string) => names.get(n) ?? n
    // All at once: the owners are shared out again a moment after any change, and must not see a rename half done.
    await Promise.all([
      ...todo.filter(([m, d]) => names.has(m.name) || d.role !== m.role).map(([m, d]) => save('members', { ...m, name: to(m.name), role: d.role })),
      ...data.conferences.filter((c) => names.has(c.owner)).map((c) => save('conferences', { ...c, owner: to(c.owner) })),
      ...data.deadlines.filter((x) => names.has(x.checkedBy)).map((x) => save('deadlines', { ...x, checkedBy: to(x.checkedBy) })),
      ...data.papers.filter((p) => p.members.some((n) => names.has(n))).map((p) => save('papers', { ...p, members: p.members.map((n) => to(n)) })),
    ])
    if (names.has(me)) setMe(names.get(me)!)
    if (withEmail) for (const [m, d] of todo) await setEmail(m, d.email)
  }
  const exportJson = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }))
    a.download = `clodis-conf-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const importJson = async (f: File) => {
    try {
      let raw: unknown
      try { raw = JSON.parse(await f.text()) } catch { throw new Error('not a backup file') }
      const d = readBackup(raw)
      if (confirm(`Import ${d.conferences.length} conferences, ${d.deadlines.length} deadlines, ${d.papers.length} papers and ${d.members.length} members? Items with the same id are overwritten; everything else stays.`)) await replaceAll(d, true)
    } catch (e) {
      alert('Import failed: ' + (e instanceof Error ? e.message : e))
    }
  }
  // Local mode only: throw away this browser's copy and take a fresh one of what the site shows publicly.
  const startOver = async () => {
    if (!confirm('This erases everything stored in this browser and copies the site\'s conferences and deadlines again. Continue?')) return
    await replaceAll(await loadPublicCopy())
    writeLocal({})
    void loadAdmin()
  }

  // Old deadlines are never deleted behind anyone's back; this lists the ones that are safe to drop.
  const obsolete = obsoleteDeadlines(data.deadlines, today)
  const cleanUp = async () => {
    if (!confirm(`Delete ${obsolete.length} deadlines that closed over a year ago and have a newer edition on record? This cannot be undone.`)) return
    setShowOld(false) // or the window would open by itself the next time a deadline grows old
    for (const d of obsolete) await remove('deadlines', d.id)
  }

  const hasDemo = [...data.papers, ...data.members, ...data.deadlines].some(isDemo)
  /** Fill the site with removable examples of every feature (see demo.ts). */
  const loadDemo = async () => {
    const roled = withSampleRoles(data.members)
    const given = roled.filter((m) => m.role !== data.members.find((x) => x.id === m.id)!.role)
    for (const m of given) await save('members', m)
    localStorage.setItem(LS_DEMO_ROLES, JSON.stringify(Object.fromEntries(given.map((m) => [m.id, m.role]))))
    const demo = demoData(rows, roled, today)
    for (const m of demo.members) await save('members', m)
    for (const d of demo.deadlines) await save('deadlines', d)
    for (const p of demo.papers) await save('papers', p)
    writeLocal({ ...readLocal(), ...demoSignIn(demo.members) })
    void loadAdmin()
  }
  const clearDemo = async () => {
    if (!confirm('Remove all sample members, papers and deadlines? Real data is not touched.')) return
    for (const p of data.papers.filter(isDemo)) await remove('papers', p.id)
    for (const d of data.deadlines.filter(isDemo)) await remove('deadlines', d.id)
    for (const m of data.members.filter(isDemo)) await remove('members', m.id)
    // Members who had no role before the sample was loaded have none again, unless it was changed since
    let given: Record<string, Role> = {}
    try { given = JSON.parse(localStorage.getItem(LS_DEMO_ROLES) ?? '{}') } catch {}
    for (const m of data.members) if (!isDemo(m) && given[m.id] && m.role === given[m.id]) await save('members', { ...m, role: '' })
    localStorage.removeItem(LS_DEMO_ROLES)
    writeLocal(Object.fromEntries(Object.entries(readLocal()).filter(([id]) => !isDemo({ id }))))
    void loadAdmin()
  }

  const members = sortMembers(data.members)
  // Who is in the lab is the admin's to change (the database refuses anyone else); a browser-only copy has no admin.
  const groups = [...new Set(members.map((m) => m.role))].sort((a, b) => roleRank(a) - roleRank(b))

  return (
    <section className="lab">
      <header className="page-head">
        <div>
          <h1>Lab</h1>
        </div>
      </header>

      <div className="lab-cols">
        <div>
          <h2>Members <span className="muted">{members.length}</span></h2>
          <div className="card mlist">
            {groups.map((g) => (
              <div key={g || 'none'} className="mgroup">
                <h3>{g || 'Unassigned'} <span>{members.filter((m) => m.role === g).length}</span></h3>
                {members.filter((m) => m.role === g).map((m) => (
                  <div key={m.id} className="mrow">
                    <Avatar name={m.name} dot />
                    <b className="m-fixed">{m.name}</b>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2>Activity</h2>
          <div className="card activity">
            {data.log.length === 0 ? (
              <p className="empty">Changes to dates, papers, conferences and members are recorded here.</p>
            ) : (
              <ul>
                {[...data.log].sort((a, b) => b.at.localeCompare(a.at)).slice(0, LOG_SHOWN).map((e) => (
                  <li key={e.id}>
                    <time>{new Date(e.at).toLocaleString('sv-SE').slice(0, 16)}</time>
                    <span className="who">{data.members.some((m) => m.name === e.by) ? <Avatar name={e.by} size={20} whole /> : e.by === 'No name' ? 'unknown' : e.by}</span>
                    <span>{e.text}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      <h2>Data</h2>
      <div className="card settings">
        {MODE === 'local' && (
          <Row title="Local mode">
            Everything is stored in this browser only. Connect Supabase (see README) to share it with the lab.
          </Row>
        )}
        <Row title="Backup" actions={<>
          <button onClick={exportJson}>Download</button>
          {manage && <button onClick={() => file.current?.click()}>Restore</button>}
          <input ref={file} type="file" accept="application/json" hidden onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = '' // or picking the same file again would not be noticed
            if (f) void importJson(f)
          }} />
        </>}>
          Download all data as one file, or restore from one. Restoring overwrites items of the same id and keeps the rest.
        </Row>
        <Row title="Old deadlines" actions={<>
          <button onClick={() => setShowOld(true)} disabled={obsolete.length === 0}>View ({obsolete.length})</button>
        </>}>
          Deadlines closed for over a year that have a newer edition.
        </Row>
        {dateless.length > 0 && (
          <Row title="No dates" actions={<button onClick={() => setShowDateless(true)}>View ({dateless.length})</button>}>
            Conferences with no deadline on record. They are not in the Deadlines table.
          </Row>
        )}
        {MODE === 'local' && (
          <Row title="Local copy" actions={<button onClick={startOver}>Start over</button>}>
            Erase what this browser holds and copy the site's conferences and deadlines again. The shared data is not touched.
          </Row>
        )}
        {MODE === 'local' && <Row title="Sample data" actions={hasDemo ? <button onClick={clearDemo}>Remove</button> : <button onClick={loadDemo}>Load</button>}>
          Example members, papers and deadlines for trying the site out, kept in this browser like everything else here. The shared site does not offer them.
        </Row>}
      </div>

      {manage && (
        <>
          <h2>Admin</h2>
          <div className="card settings admin">
            <Row title="Members" actions={<>
              {changedMembers.length > 0 && <button onClick={() => setDrafts({})}>Cancel</button>}
              <button className="primary" disabled={!changedMembers.length} onClick={saveAll}>Save{changedMembers.length > 0 ? ` (${changedMembers.length})` : ''}</button>
            </>}>
              Members and their roles.
              {withEmail && <> A member signs in with Google using this e-mail; clear it to remove access. Admins can edit this list.</>}
              {local && <span className="set-msg"> Local mode: this list is a rehearsal kept in this browser. Nobody can sign in with it.</span>}
              {withEmail && !local && !google && <span className="set-msg"> Google sign-in is not switched on in Supabase yet, so nobody can use this for now.</span>}
            </Row>
            <ul className="adm-members">
              {members.map((m) => (
                <MemberRow key={m.id} m={m} d={drafts[m.id] ?? stored(m)} withEmail={withEmail} changed={isChanged(m)} onChange={(d) => { setDrafts({ ...drafts, [m.id]: d }); if (errs[m.id]) setErrs(({ [m.id]: _, ...rest }) => rest) }} onEnter={saveAll}>
                  {withEmail && <>
                    <button className={'adm-toggle' + (emails[m.id]?.admin || own(m) ? ' on' : '') + (own(m) ? ' self' : '')} aria-pressed={!!emails[m.id]?.admin || own(m)} disabled={!emails[m.id] || own(m)}
                      onClick={() => setAdmin(m, !emails[m.id]?.admin)}>Admin</button>
                  </>}
                  {own(m) ? <span /> : <button className="ghost" aria-label={`Remove ${m.name}`} onClick={() => removeMember(m)}><Icon name="close" size={14} /></button>}
                  {/* A save that did not go through: why, under the e-mail box of that line, for a few seconds */}
                  {errs[m.id] && <span className="row-err" role="alert">{errs[m.id]}</span>}
                </MemberRow>
              ))}
              <li className="new">
                <input className="m-name" placeholder="Add a member: name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} aria-label="New member name" />
                <select className={role ? '' : 'unset'} value={role} onChange={(e) => setRole(e.target.value as Role | 'none')} aria-label="Role"><option value="" hidden>Role</option>{ROLES.map((r) => <option key={r}>{r}</option>)}<option value="none">Unassigned</option></select>
                {withEmail && <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="E-mail" aria-label="E-mail of the new member" />}
                <button className="primary" onClick={add} disabled={!canAdd}>Add</button>
              </li>
            </ul>
          </div>
        </>
      )}
      {supabase && !session && google && (
        <p className="lab-foot"><button className="link" onClick={signInGoogle}>Sign in with Google</button></p>
      )}
      {showDateless && dateless.length > 0 && !editConf && !firstDate && (
        <Modal title={`No dates (${dateless.length})`} onClose={() => setShowDateless(false)}>
          <p className="muted old-hint">Add a deadline to put a conference back in the table, or open it to delete it.</p>
          <ul className="set-list">
            {dateless.map((c) => (
              <li key={c.id}>
                <b>{c.acronym}</b>
                <span className="grow" />
                <button onClick={() => setFirstDate(blankRow(c, Number(today.slice(0, 4)) + 1))}>Add dates</button>
                <button onClick={() => setEditConf(c)}>Edit</button>
              </li>
            ))}
          </ul>
          <div className="old-foot">
            <button onClick={() => setShowDateless(false)}>Close</button>
          </div>
        </Modal>
      )}
      {editConf && <ConfModal conf={editConf} onClose={() => setEditConf(null)} />}
      {firstDate && <DeadlineModal row={firstDate} onClose={() => setFirstDate(null)} />}
      {showOld && obsolete.length > 0 && (
        <Modal title={`Old deadlines (${obsolete.length})`} onClose={() => setShowOld(false)}>
          <p className="muted old-hint">Clean up deletes these. Each has a newer edition of the same conference on record.</p>
          <ul className="set-list">
            {[...obsolete].sort((x, y) => x.deadline.localeCompare(y.deadline)).map((d) => (
              <li key={d.id}>
                <b>{data.conferences.find((c) => c.id === d.confId)?.acronym ?? d.confId}{/^\d+\/\d+$/.test(d.round) ? ` R${d.round}` : d.round ? ` (${d.round})` : ''}</b>
                <span className="muted">{d.year}</span>
                <span className="grow" />
                <span>closed {fmt(d.deadline)}</span>
              </li>
            ))}
          </ul>
          <div className="old-foot">
            <button onClick={() => setShowOld(false)}>Close</button>
            <button className="danger-btn" onClick={cleanUp}>Clean up</button>
          </div>
        </Modal>
      )}
    </section>
  )
}
