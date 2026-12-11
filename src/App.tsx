import { useEffect, useState } from 'react'
import { APP_NAME, LAB_NAME, sortMembers } from './logic'
import Deadlines from './pages/Deadlines'
import Inbox from './pages/Inbox'
import Lab from './pages/Lab'
import Research from './pages/Research'
import Timeline from './pages/Timeline'
import { MODE, signInGoogle, supabase, useStore } from './store'
import { Avatar, Icon, Modal } from './ui'

const TABS = [
  { key: 'deadlines', label: 'Deadlines', icon: 'calendar' },
  { key: 'timeline', label: 'Timeline', icon: 'timeline' },
  { key: 'papers', label: 'Research', icon: 'papers' },
  { key: 'inbox', label: 'Inbox', icon: 'inbox' },
  { key: 'lab', label: 'Lab', icon: 'lab' },
] as const
type Tab = (typeof TABS)[number]['key']
const isTab = (h: string): h is Tab => TABS.some((t) => t.key === h)

/** Picks who this browser acts as. Shown once when nobody is picked yet, and from the sidebar to switch. */
function NameModal({ onClose }: { onClose: () => void }) {
  const { data, me, setMe } = useStore()
  return (
    <Modal title="Who are you?" onClose={onClose}>
      <p className="muted">Pick your name so your changes show up under it. This browser remembers it.</p>
      <div className="name-pick">
        {sortMembers(data.members).map((m) => (
          <button key={m.id} className={m.name === me ? 'on' : ''} aria-pressed={m.name === me} onClick={() => { setMe(m.name); onClose() }}>{m.name}</button>
        ))}
      </div>
      <footer><span className="grow" /><button onClick={onClose}>{me ? 'Cancel' : 'Not now'}</button></footer>
    </Modal>
  )
}

export default function App() {
  const { ready, error, unsaved, dismissUnsaved, rows, data, today, me, session, guest, google, locked } = useStore()
  const [askedName, setAskedName] = useState(false)
  const [pickName, setPickName] = useState(false)
  const [tab, setTab] = useState<Tab>(() => (isTab(location.hash.slice(1)) ? (location.hash.slice(1) as Tab) : 'deadlines'))
  useEffect(() => {
    location.hash = tab
    document.title = `${guest ? 'Deadlines' : TABS.find((t) => t.key === tab)!.label} · ${APP_NAME}`
  }, [tab, guest])
  useEffect(() => {
    // Follow the back button and hand-edited #tab URLs.
    const onHash = () => { if (isTab(location.hash.slice(1))) setTab(location.hash.slice(1) as Tab) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  if (!ready) return <p className="loading">Loading…</p>
  // A guest sees the deadlines and nothing else, whatever the address bar says.
  const tabs = guest ? TABS.filter((t) => t.key === 'deadlines') : TABS
  const shownTab: Tab = guest ? 'deadlines' : tab

  const mineOnly = (owner: string) => !me || owner === me
  // The badge counts what waits for a decision: collected dates to confirm, and verified dates that changed.
  const todo = rows.filter((r) => mineOnly(r.conf.owner) && (r.autoDiff || (r.at > Date.now() && r.status === 'auto'))).length
  const meRole = data.members.find((m) => m.name === me)?.role

  return (
    <div className="app">
      <aside className="side">
        <div className="brand"><b>{APP_NAME}</b></div>
        <nav>
          {tabs.map((t) => (
            <button key={t.key} className={shownTab === t.key ? 'on' : ''} onClick={() => setTab(t.key)} aria-current={shownTab === t.key ? 'page' : undefined}
              // On a narrow screen only the icon shows: the name is still there for a screen reader and on hover
              aria-label={t.key === 'inbox' && todo > 0 ? `${t.label}, ${todo} to check` : t.label} title={t.label}>
              <Icon name={t.icon} size={17} /> <span>{t.label}</span>
              {t.key === 'inbox' && todo > 0 && <span className="count">{todo}</span>}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          {guest && session && (
            // Signed in with a Google address the admin has not listed.
            <div className="guest-box guest-who">
              <p className="muted">This account is not a lab member yet. Ask the lab admin to add you.</p>
              <button className="ghost" title={`Sign out (${session})`} aria-label="Sign out" onClick={() => supabase!.auth.signOut()}><Icon name="out" size={15} /></button>
            </div>
          )}
          {guest && !session && (
            <div className="guest-box">
              <p className="muted">You are viewing the public deadlines. Lab members can sign in for more.</p>
              {google && <button className="primary" onClick={signInGoogle}>Sign in with Google</button>}
            </div>
          )}
          {!guest && locked && (
            <div className="me">
              <Avatar name={me} dot />
              <span className="me-text">
                <b>{me}</b>
                <small className="muted">{meRole || 'Unassigned'}</small>
              </span>
              <button className="ghost" title={`Sign out (${session})`} aria-label="Sign out" onClick={() => confirm('Sign out?') && supabase!.auth.signOut()}><Icon name="out" size={15} /></button>
            </div>
          )}
          {!guest && !locked && (
            <button className="me" onClick={() => setPickName(true)}>
              <Avatar name={me || '?'} dot />
              <span className="me-text">
                <b>{me || 'Pick your name'}</b>
                <small className="muted">{me ? meRole || 'Unassigned' : 'Not picked yet'}</small>
              </span>
              <Icon name="down" size={14} />
            </button>
          )}
          {MODE === 'local' && <p className="sync muted"><b className="local-tag">Local</b>Not shared</p>}
        </div>
      </aside>
      <main>
        {error && <p className="error">Something went wrong: {error}</p>}
        {unsaved && (
          <p className="error unsaved" role="alert">
            <span><b>Not saved.</b> Your last change was not stored ({unsaved}). The page shows what is stored now: make the change again.</span>
            <button onClick={dismissUnsaved}>Dismiss</button>
          </p>
        )}
        {shownTab === 'deadlines' && <Deadlines />}
        {shownTab === 'timeline' && <Timeline />}
        {shownTab === 'papers' && <Research />}
        {shownTab === 'inbox' && <Inbox />}
        {shownTab === 'lab' && <Lab />}
      </main>
      {/* Nobody picked yet (an admin whose address is not tied to a member, on a new browser): ask once per page load. */}
      {!guest && data.members.length > 0 && !locked && (pickName || (MODE === 'supabase' && !me && !askedName)) && <NameModal onClose={() => { setPickName(false); setAskedName(true) }} />}
    </div>
  )
}
