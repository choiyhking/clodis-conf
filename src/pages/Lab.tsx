import { useEffect, useRef, useState, type ReactNode } from 'react'
import { demoData, isDemo, withSampleRoles } from '../demo'
import { fmt, obsoleteDeadlines, roleRank, sortMembers, uid } from '../logic'
import { MODE, inviteUrl, loadSeed, signInGoogle, supabase, useStore } from '../store'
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

export default function Lab() {
  const { data, rows, today, save, remove, replaceAll, session, access, google, me, setMe } = useStore()
  const [invite, setInvite] = useState('')
  const [inviteMsg, setInviteMsg] = useState('')
  /** Put a link on the clipboard; false when the browser refuses, so the link is shown to copy by hand. */
  const copy = async (url: string) => {
    try { await navigator.clipboard.writeText(url); return true } catch { return false }
  }
  /** The shared link for everybody: fetch it (made anew if it was turned off) and copy it. */
  const getInvite = async () => {
    const { data: code, error } = await supabase!.rpc('invite_code')
    if (error || !code) return setInviteMsg(error?.message ?? 'Could not get the link.')
    const url = inviteUrl(code as string)
    setInvite(url)
    setInviteOn(true)
    setInviteMsg((await copy(url)) ? 'Copied.' : 'Copy the link below.')
  }
  const closeInvite = async () => {
    if (!confirm('Turn off the shared link? It stops working, and every browser that joined with it loses access. Google sign-in keeps working.')) return
    const { error } = await supabase!.rpc('close_invite')
    setInvite('')
    setInviteMsg(error ? error.message : 'Turned off.')
    void loadAdmin()
  }
  // Who may sign in with Google: member id → the address the admin listed, and whether it has signed in yet.
  const [emails, setEmails] = useState<Record<string, { email: string; seen: boolean }>>({})
  const [emailMsg, setEmailMsg] = useState<{ id: string; text: string } | null>(null)
  const [inviteOn, setInviteOn] = useState(false)
  const loadAdmin = async () => {
    if (!supabase || access !== 'admin') return
    const [{ data: list }, { data: on }] = await Promise.all([supabase.rpc('member_emails'), supabase.rpc('invite_on')])
    setEmails(Object.fromEntries(((list ?? []) as { member_id: string; email: string; seen: boolean }[]).map((x) => [x.member_id, { email: x.email, seen: x.seen }])))
    setInviteOn(on === true)
  }
  useEffect(() => { void loadAdmin() }, [access])
  /** Save a member's Google address; an empty box takes them off the list, which signs them out for good. */
  const setEmail = async (m: Member, box: HTMLInputElement) => {
    const value = box.value.trim().toLowerCase()
    const before = emails[m.id]?.email ?? ''
    if (value === before) return
    if (!value && !confirm(`Take ${m.name} off the list? They can no longer sign in. Nobody else is affected.`)) return void (box.value = before)
    const { error } = await supabase!.rpc('set_member_email', { p_member: m.id, p_email: value })
    setEmailMsg({ id: m.id, text: error ? error.message : value ? 'Saved.' : 'Removed.' })
    void loadAdmin()
  }
  /** Removing a member also takes their address off the list (the database refuses it anyway once the member is gone). */
  const removeMember = async (m: Member) => {
    if (!confirm(`Remove ${m.name}? Their conferences and papers keep the name.${supabase ? ' They can no longer sign in.' : ''}`)) return
    await remove('members', m.id)
    if (supabase && access === 'admin') { await supabase.rpc('set_member_email', { p_member: m.id, p_email: '' }); void loadAdmin() }
  }
  const emailState = (m: Member) => !emails[m.id] ? 'Cannot sign in' : emails[m.id].seen ? 'Has signed in' : 'Not signed in yet'
  const [name, setName] = useState('')
  const [changePw, setChangePw] = useState(false)
  const [showOld, setShowOld] = useState(false)
  const [role, setRole] = useState<Role>('')
  const file = useRef<HTMLInputElement>(null)

  const add = async () => {
    if (!name.trim()) return
    if (data.members.some((m) => m.name === name.trim())) return alert('Someone with that name already exists.')
    await save('members', { id: uid(), name: name.trim(), role })
    setName('')
  }
  /** Names are how conferences and papers refer to people, so a rename has to follow them everywhere. */
  const rename = async (m: Member, next: string) => {
    next = next.trim()
    if (!next || next === m.name) return
    if (data.members.some((x) => x.name === next)) return alert('Someone with that name already exists.')
    await save('members', { ...m, name: next })
    for (const c of data.conferences.filter((c) => c.owner === m.name)) await save('conferences', { ...c, owner: next })
    for (const d of data.deadlines.filter((d) => d.checkedBy === m.name)) await save('deadlines', { ...d, checkedBy: next })
    for (const p of data.papers.filter((p) => p.members.includes(m.name))) await save('papers', { ...p, members: p.members.map((x) => (x === m.name ? next : x)) })
    if (me === m.name) setMe(next)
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
                    <input className="m-name" defaultValue={m.name} key={m.name} aria-label="Name" onBlur={(e) => rename(m, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                    <select value={m.role} onChange={(e) => save('members', { ...m, role: e.target.value as Role })} aria-label="Role">
                      <option value="">Role not set</option>{ROLES.map((r) => <option key={r}>{r}</option>)}
                    </select>
                    <button className="ghost" aria-label={`Remove ${m.name}`} title="Remove" onClick={() => removeMember(m)}><Icon name="close" size={14} /></button>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="mrow new card">
            <Icon name="plus" size={14} />
            <input className="m-name" placeholder="Add a member: name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} aria-label="New member name" />
            <select value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label="Role"><option value="" hidden>Role</option>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
            <button className="primary" onClick={add} disabled={!name.trim()}>Add</button>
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
                    <time title={e.at}>{new Date(e.at).toLocaleString('sv-SE').slice(0, 16)}</time>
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
          <button onClick={() => file.current?.click()}>Restore</button>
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
        <Row title="Sample data" actions={hasDemo ? <button onClick={clearDemo}>Remove</button> : <button onClick={loadDemo}>Load</button>}>
          Example members, papers and deadlines for trying the site out. Removing them leaves real data alone.
        </Row>
      </div>

      {access === 'admin' && (
        <>
          <h2>Admin</h2>
          <div className="card settings admin">
            <Row title="Google sign-in">
              Type each member's Google address. They press Sign in with Google and are in under their own name, on any device. Empty the box (a graduate) and only that person is cut off.
              {!google && <span className="set-msg"> Google sign-in is not switched on in Supabase yet, so nobody can use this for now.</span>}
            </Row>
            <ul className="plinks">
              {members.map((m) => (
                <li key={m.id}>
                  <Avatar name={m.name} whole />
                  <input type="email" placeholder="name@gmail.com" defaultValue={emails[m.id]?.email ?? ''} key={emails[m.id]?.email ?? ''} aria-label={`Google address of ${m.name}`}
                    onBlur={(e) => setEmail(m, e.target)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                  <span className="muted">{emailState(m)}</span>
                  {emailMsg?.id === m.id && <span className="set-msg" role="status">{emailMsg.text}</span>}
                </li>
              ))}
            </ul>
            <Row title="Shared link" actions={<>
              <button onClick={getInvite}>Copy link</button>
              <button className="danger-btn" onClick={closeInvite} disabled={!inviteOn}>Turn off</button>
            </>}>
              One link for everybody, with no sign-in. It cannot be cut off for one person, and whoever has it gets in. It is {inviteOn ? 'on' : 'off'} now. Keep it off once everyone signs in with Google.
              {inviteMsg && <span className="set-msg" role="status"> {inviteMsg}</span>}
            </Row>
            {invite && <div className="set-row"><input className="invite-url" readOnly value={invite} onFocus={(e) => e.target.select()} aria-label="Invite link" /></div>}
            {session && (
              <Row title="Admin account" actions={<>
                <button onClick={() => setChangePw(true)}>Change password</button>
                <button onClick={() => confirm('Sign out?') && supabase!.auth.signOut()}>Sign out</button>
              </>}>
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
      {supabase && session && access !== 'admin' && (
        <p className="lab-foot muted">Signed in as {session}. <button className="link" onClick={() => confirm('Sign out?') && supabase!.auth.signOut()}>Sign out</button></p>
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
