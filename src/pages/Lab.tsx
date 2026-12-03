import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { demoData, isDemo, withSampleRoles } from '../demo'
import { fmt, obsoleteDeadlines, roleRank, sortMembers, uid } from '../logic'
import { MODE, loadSeed, signInGoogle, supabase, useStore } from '../store'
import { ROLES, type Data, type Member, type Role } from '../types'
import { Avatar, Field, Icon, Modal } from '../ui'

function PasswordModal({ onClose }: { onClose: () => void }) {
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [msg, setMsg] = useState('')
  const submit = async () => {
    if (a.length < 8) return setMsg('Use at least 8 characters.')
    if (a !== b) return setMsg('The two passwords do not match.')
    const { error } = await supabase!.auth.updateUser({ password: a })
    if (error) return setMsg(error.message)
    alert('Password changed.')
    onClose()
  }
  return (
    <Modal title="Change password" onClose={onClose}>
      <form className="grid" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <Field label="New password" span><input type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} autoFocus /></Field>
        <Field label="Again" span><input type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} /></Field>
        {msg && <p className="span" role="status">{msg}</p>}
        <footer className="span">
          <span className="grow" />
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary">Save</button>
        </footer>
      </form>
    </Modal>
  )
}

/** One line of a settings card: what it is on the left, what you can do on the right. */
const Row = ({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) => (
  <div className="set-row">
    <div className="set-text"><b>{title}</b><p className="muted">{children}</p></div>
    {actions && <div className="set-acts">{actions}</div>}
  </div>
)

type Draft = { name: string; role: Role; email: string }
/** One member's line in the Admin area. What is typed stays on the page until the one Save button is pressed. */
function MemberRow({ m, d, withEmail, changed, onChange, onEnter, children }: { m: Member; d: Draft; withEmail: boolean; changed: boolean; onChange: (d: Draft) => void; onEnter: () => void; children: ReactNode }) {
  const enter = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') onEnter() }
  return (
    <li className={changed ? 'changed' : ''}>
      <input className="m-name" value={d.name} aria-label="Name" onChange={(e) => onChange({ ...d, name: e.target.value })} onKeyDown={enter} />
      <select value={d.role} onChange={(e) => onChange({ ...d, role: e.target.value as Role })} aria-label="Role">
        {ROLES.map((r) => <option key={r}>{r}</option>)}<option value="">Role not set</option>
      </select>
      {withEmail && <input type="email" value={d.email} aria-label={`Google address of ${m.name}`} onChange={(e) => onChange({ ...d, email: e.target.value })} onKeyDown={enter} />}
      {children}
    </li>
  )
}

export default function Lab() {
  const { data, rows, today, save, remove, replaceAll, session, access, google, locked, me, setMe } = useStore()
  // Read by what follows (the member lines' drafts), so these come first.
  const manage = MODE === 'local' || access === 'admin'
  const withEmail = !!supabase && access === 'admin' // the Google addresses exist only in shared mode
  // Who may sign in with Google: member id → the address the admin listed, and whether it has signed in yet.
  const [emails, setEmails] = useState<Record<string, { email: string; seen: boolean; admin: boolean }>>({})
  const [emailMsg, setEmailMsg] = useState<{ id: string; text: string } | null>(null)
  const loadAdmin = async () => {
    if (!supabase || access !== 'admin') return
    const { data: list } = await supabase.rpc('member_emails')
    setEmails(Object.fromEntries(((list ?? []) as { member_id: string; email: string; seen: boolean; admin: boolean }[]).map((x) => [x.member_id, { email: x.email, seen: x.seen, admin: !!x.admin }])))
  }
  useEffect(() => { void loadAdmin() }, [access])
  /** Save a member's Google address; an empty box takes them off the list, which signs them out for good. */
  const setEmail = async (m: Member, typed: string) => {
    const value = typed.trim().toLowerCase()
    const before = emails[m.id]?.email ?? ''
    if (value === before) return
    if (!value && own(m)) return setEmailMsg({ id: m.id, text: 'You cannot take yourself off the list.' })
    if (!value && !confirm(`Take ${m.name} off the list? They can no longer sign in. Nobody else is affected.`)) return
    const { error } = await supabase!.rpc('set_member_email', { p_member: m.id, p_email: value })
    setEmailMsg({ id: m.id, text: error ? error.message : value ? 'Saved.' : 'Removed.' })
    void loadAdmin()
  }
  /** Give a member the admin's rights (they use them with their Google sign-in), or take them back. */
  const setAdmin = async (m: Member, on: boolean) => {
    if (on ? !confirm(`Make ${m.name} an admin? They can then add and remove members and admins.`) : !confirm(`Take admin rights from ${m.name}?`)) return
    const { error } = await supabase!.rpc('set_member_admin', { p_member: m.id, p_admin: on })
    if (error) setEmailMsg({ id: m.id, text: error.message })
    void loadAdmin()
  }
  /** Removing a member also takes their address off the list (the database refuses it anyway once the member is gone). */
  // The line of the member who is signed in: removing it, or its address, would shut them out of their own site.
  const own = (m: Member) => locked && m.name === me
  const removeMember = async (m: Member) => {
    if (own(m)) return
    if (!confirm(`Remove ${m.name}? Their conferences and papers keep the name.${supabase ? ' They can no longer sign in.' : ''}`)) return
    await remove('members', m.id)
    if (supabase && access === 'admin') { await supabase.rpc('set_member_email', { p_member: m.id, p_email: '' }); void loadAdmin() }
  }
  const emailState = (m: Member) => !emails[m.id] ? 'Cannot sign in' : emails[m.id].seen ? 'Has signed in' : 'Not signed in yet'
  const [name, setName] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [changePw, setChangePw] = useState(false)
  const [showOld, setShowOld] = useState(false)
  const [role, setRole] = useState<Role>('')
  const file = useRef<HTMLInputElement>(null)

  const add = async () => {
    if (!name.trim()) return
    if (data.members.some((m) => m.name === name.trim())) return alert('Someone with that name already exists.')
    const id = uid(), address = newEmail.trim().toLowerCase()
    await save('members', { id, name: name.trim(), role })
    setName('')
    setRole('')
    setNewEmail('')
    // The address goes with the new member; if the database refuses it, the member is there and the reason shows on their line.
    if (address && supabase && access === 'admin') {
      const { error } = await supabase.rpc('set_member_email', { p_member: id, p_email: address })
      if (error) setEmailMsg({ id, text: error.message })
      void loadAdmin()
    }
  }
  /** Names are how conferences and papers refer to people, so a rename has to follow them everywhere. */
  const rename = async (m: Member, next: string) => {
    next = next.trim()
    if (!next || next === m.name) return
    if (data.members.some((x) => x.name === next)) return alert('Someone with that name already exists.')
    // All at once: the owners are shared out again a moment after any change, and must not see the rename half done.
    await Promise.all([
      save('members', { ...m, name: next }),
      ...data.conferences.filter((c) => c.owner === m.name).map((c) => save('conferences', { ...c, owner: next })),
      ...data.deadlines.filter((d) => d.checkedBy === m.name).map((d) => save('deadlines', { ...d, checkedBy: next })),
      ...data.papers.filter((p) => p.members.includes(m.name)).map((p) => save('papers', { ...p, members: p.members.map((x) => (x === m.name ? next : x)) })),
    ])
    if (me === m.name) setMe(next)
  }
  /** Save on a member's line: name, role and Google address together, only when pressed. */
  const saveRow = async (m: Member, d: Draft) => {
    const next = d.name.trim()
    if (!next) return
    if (next !== m.name) await rename({ ...m, role: d.role }, next)
    else if (d.role !== m.role) await save('members', { ...m, role: d.role })
    if (withEmail) await setEmail(m, d.email)
  }
  // Edits to the member lines wait here, by member id, until Save.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const stored = (m: Member): Draft => ({ name: m.name, role: m.role, email: emails[m.id]?.email ?? '' })
  const isChanged = (m: Member) => {
    const d = drafts[m.id], was = stored(m)
    return !!d && !!d.name.trim() && (d.name.trim() !== was.name || d.role !== was.role || (withEmail && d.email.trim().toLowerCase() !== was.email))
  }
  const changedMembers = data.members.filter(isChanged)
  const saveAll = async () => {
    const todo = changedMembers.map((m) => [m, drafts[m.id]] as const)
    setDrafts({})
    for (const [m, d] of todo) await saveRow(m, d)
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
      const d = JSON.parse(await f.text()) as Data
      if (!Array.isArray(d.conferences) || !Array.isArray(d.deadlines)) throw new Error('not a backup file')
      if (confirm(`Import ${d.conferences.length} conferences, ${d.deadlines.length} deadlines and ${d.papers?.length ?? 0} papers? Items with the same id are overwritten.`)) await replaceAll(d)
    } catch (e) {
      alert('Import failed: ' + (e instanceof Error ? e.message : e))
    }
  }
  const seed = async () => {
    const msg = MODE === 'local'
      ? 'This erases everything stored in this browser and reloads the original spreadsheet data. Continue?'
      : 'This writes the original spreadsheet conferences and deadlines into the shared database, overwriting items with the same id. Continue?'
    if (!confirm(msg)) return
    const s = await loadSeed()
    await replaceAll(MODE === 'local' ? s : { ...s, papers: data.papers, members: data.members.length ? data.members : s.members })
  }

  // Old deadlines are never deleted behind anyone's back; this lists the ones that are safe to drop.
  const obsolete = obsoleteDeadlines(data.deadlines, today)
  const cleanUp = async () => {
    if (!confirm(`Delete ${obsolete.length} deadlines that closed over a year ago and have a newer edition on record? This cannot be undone.`)) return
    for (const d of obsolete) await remove('deadlines', d.id)
  }

  const hasDemo = [...data.papers, ...data.members, ...data.deadlines].some(isDemo)
  /** Fill the site with removable examples of every feature (see demo.ts). */
  const loadDemo = async () => {
    const roled = withSampleRoles(data.members)
    for (const m of roled) if (m.role !== data.members.find((x) => x.id === m.id)!.role) await save('members', m)
    const demo = demoData(rows, roled, today)
    for (const m of demo.members) await save('members', m)
    for (const d of demo.deadlines) await save('deadlines', d)
    for (const p of demo.papers) await save('papers', p)
  }
  const clearDemo = async () => {
    if (!confirm('Remove all sample members, papers and deadlines? Real data is not touched.')) return
    for (const p of data.papers.filter(isDemo)) await remove('papers', p.id)
    for (const d of data.deadlines.filter(isDemo)) await remove('deadlines', d.id)
    for (const m of data.members.filter(isDemo)) await remove('members', m.id)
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
                <h3>{g || 'Role not set'} <span>{members.filter((m) => m.role === g).length}</span></h3>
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
                {[...data.log].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200).map((e) => (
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
          <input ref={file} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
        </>}>
          Save everything as one file, or load such a file back in. Restoring overwrites items with the same id.
        </Row>
        <Row title="Old deadlines" actions={<>
          <button onClick={() => setShowOld(true)} disabled={obsolete.length === 0}>View ({obsolete.length})</button>
          <button onClick={cleanUp} disabled={obsolete.length === 0}>Clean up</button>
        </>}>
          Deadlines that closed over a year ago and have a newer edition on record. The latest closed edition of each conference is always kept.
        </Row>
        {MODE === 'local' && (
          <Row title="Spreadsheet data" actions={<button onClick={seed}>Reset</button>}>
            Erase what this browser holds and start again from the original spreadsheet.
          </Row>
        )}
        {manage && <Row title="Sample data" actions={hasDemo ? <button onClick={clearDemo}>Remove</button> : <button onClick={loadDemo}>Load</button>}>
          Example members, papers and deadlines for trying the site out. Removing them leaves real data alone.
        </Row>}
      </div>

      {manage && (
        <>
          <h2>Admin</h2>
          <div className="card settings admin">
            <Row title="Members" actions={<>
              {changedMembers.length > 0 && <button onClick={() => setDrafts({})}>Cancel</button>}
              <button className="primary" disabled={!changedMembers.length} onClick={saveAll}>Save{changedMembers.length > 1 ? ` (${changedMembers.length})` : ''}</button>
            </>}>
              Add, rename or remove members and set their role.
              {withEmail && <> A member signs in with the Google address typed here, under their own name, on any device. Empty the box (a graduate) and only that person is cut off. Press Admin to give a member the same rights as you.</>}
              {withEmail && !google && <span className="set-msg"> Google sign-in is not switched on in Supabase yet, so nobody can use this for now.</span>}
            </Row>
            <ul className={'adm-members' + (withEmail ? '' : ' no-email')}>
              {members.map((m) => (
                <MemberRow key={m.id} m={m} d={drafts[m.id] ?? stored(m)} withEmail={withEmail} changed={isChanged(m)} onChange={(d) => setDrafts({ ...drafts, [m.id]: d })} onEnter={saveAll}>
                  {withEmail && <>
                    {emailMsg?.id === m.id ? <span className="set-msg" role="status">{emailMsg.text}</span> : <span className={'sign ' + (!emails[m.id] ? 'none' : emails[m.id].seen ? 'in' : 'wait')}>{emailState(m)}</span>}
                    <button className={'adm-toggle' + (emails[m.id]?.admin || own(m) ? ' on' : '') + (own(m) ? ' self' : '')} aria-pressed={!!emails[m.id]?.admin || own(m)} disabled={!emails[m.id] || own(m)}
                      onClick={() => setAdmin(m, !emails[m.id]?.admin)}>Admin</button>
                  </>}
                  {own(m) ? <span /> : <button className="ghost" aria-label={`Remove ${m.name}`} onClick={() => removeMember(m)}><Icon name="close" size={14} /></button>}
                </MemberRow>
              ))}
              <li className="new">
                <input className="m-name" placeholder="Add a member: name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} aria-label="New member name" />
                <select value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label="Role"><option value="" hidden>Role</option>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
                {withEmail && <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Google address (optional)" aria-label="Google address of the new member" />}
                <button className="primary" onClick={add} disabled={!name.trim()}>Add</button>
              </li>
            </ul>
            {/* Only the password account has something to do here; signing out is in the sidebar for everyone. */}
            {session && access === 'admin' && !locked && (
              <Row title="Admin account" actions={<button onClick={() => setChangePw(true)}>Change password</button>}>
                Signed in as {session}.
              </Row>
            )}
          </div>
        </>
      )}
      {supabase && !session && (
        <p className="lab-foot">
          {google && <button className="link" onClick={signInGoogle}>Sign in with Google</button>}
          <button className="link" onClick={() => (location.hash = 'admin')}>Admin sign in</button>
        </p>
      )}
      {showOld && obsolete.length > 0 && (
        <Modal title={`Old deadlines (${obsolete.length})`} onClose={() => setShowOld(false)}>
          <p className="muted old-hint">Clean up deletes these. Each has a newer edition of the same conference on record.</p>
          <ul className="set-list">
            {[...obsolete].sort((x, y) => x.deadline.localeCompare(y.deadline)).map((d) => (
              <li key={d.id}>
                <b>{data.conferences.find((c) => c.id === d.confId)?.acronym ?? d.confId}{d.round ? ` R${d.round}` : ''}</b>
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
      {changePw && <PasswordModal onClose={() => setChangePw(false)} />}
    </section>
  )
}
