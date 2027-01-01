import { Activity, Bell, BookOpen, ChevronDown, ClipboardCheck, FileText, FolderClosed, LayoutGrid, Menu, MessageSquare, Repeat, Search, ShieldCheck, Users, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useMe } from '../lib/auth'
import { useData } from '../lib/data'
import { supabase } from '../lib/supabase'
import { ago, taskKey } from '../lib/util'
import { ProfileForm } from './forms'
import { roleName } from './RoleBadge'
import { Avatar, Empty, Logo, Spinner, usePopover } from './ui'

const NAV = [
  ['/app', 'Overview', LayoutGrid], ['/app/my-work', 'My Work', ClipboardCheck], ['/app/projects', 'Projects', FolderClosed],
  ['/app/activity', 'Project Activity', Activity], ['/app/stories', 'Story Updates', BookOpen], ['/app/team', 'Team Members', Users],
  ['/app/work-requests', 'Work Requests', MessageSquare], ['/app/change-requests', 'Change Requests', Repeat], ['/app/reports', 'Reports', FileText],
] as const
const TOP = [['/app', 'Overview'], ['/app/projects', 'Projects'], ['/app/activity', 'Activity'], ['/app/team', 'Team'], ['/app/reports', 'Reports']] as const

function SearchBox() {
  const { db, project, team } = useData()
  const { open, setOpen, ref } = usePopover()
  const [q, setQ] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const go = useNavigate()
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.current?.focus() } }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  const s = q.trim().toLowerCase()
  const has = (...v: string[]) => v.some((x) => x.toLowerCase().includes(s))
  const hits = s ? [
    ...db.projects.filter((p) => has(p.name, p.code_name)).slice(0, 4).map((p) => ({ id: p.id, kind: 'Project', text: p.name, to: `/app/projects/${p.id}` })),
    ...db.tasks.filter((t) => has(t.title, taskKey(t, project(t.project_id)))).slice(0, 5).map((t) => ({ id: t.id, kind: 'Task', text: t.title, to: `/app/projects/${t.project_id}` })),
    ...team.filter((m) => has(m.full_name, roleName(m.team_role))).slice(0, 4).map((m) => ({ id: m.id, kind: 'Member', text: m.full_name, to: `/app/activity?member=${m.id}` })),
    ...db.story_entries.filter((e) => has(e.chapter_title)).slice(0, 4).map((e) => ({ id: e.id, kind: 'Story', text: e.chapter_title, to: `/app/stories?entry=${e.id}` })),
  ] : []
  const pick = (to: string) => { go(to); setQ(''); setOpen(false); input.current?.blur() }
  return (
    <div className="search" ref={ref}>
      <Search size={16} />
      <input ref={input} value={q} placeholder="Search workspace…" aria-label="Search workspace" onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true) }} onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) pick(hits[0].to) }} />
      <kbd>Ctrl K</kbd>
      {open && s && <div className="popover wide">{hits.length ? hits.map((h) => <button key={h.id} onClick={() => pick(h.to)}><small>{h.kind}</small>{h.text}</button>) : <Empty>No matches.</Empty>}</div>}
    </div>
  )
}

function Notifications() {
  const { db, run } = useData()
  const { open, setOpen, ref } = usePopover()
  const go = useNavigate()
  const unread = db.notifications.filter((n) => !n.is_read).length
  const toggle = () => {
    if (!open && unread) void run(() => supabase.from('notifications').update({ is_read: true }).eq('is_read', false), null, ['notifications'])
    setOpen(!open)
  }
  return (
    <div className="pop-wrap" ref={ref}>
      <button className="icon-btn boxed" aria-label={`Notifications, ${unread} unread`} onClick={toggle}><Bell size={18} />{unread > 0 && <i className="badge">{unread}</i>}</button>
      {open && <div className="popover right">{db.notifications.length ? db.notifications.slice(0, 15).map((n) => <button key={n.id} className={n.is_read ? '' : 'unread'} onClick={() => { go(n.link); setOpen(false) }}>{n.body}<small>{ago(n.created_at)}</small></button>) : <Empty>No notifications yet.</Empty>}</div>}
    </div>
  )
}

function UserMenu() {
  const me = useMe()
  const { open, setOpen, ref } = usePopover()
  const [edit, setEdit] = useState(false)
  return (
    <div className="pop-wrap" ref={ref}>
      <button className="user-btn" aria-expanded={open} onClick={() => setOpen(!open)}><Avatar name={me.full_name} path={me.avatar_path} size={30} /><span>{me.full_name}</span><ChevronDown size={14} /></button>
      {open && <div className="popover right">
        <button onClick={() => { setEdit(true); setOpen(false) }}>Your profile</button>
        <Link to="/">Home Page</Link>
        <button onClick={() => void supabase.auth.signOut()}>Log out</button>
      </div>}
      {edit && <ProfileForm onClose={() => setEdit(false)} />}
    </div>
  )
}

export function Layout() {
  const me = useMe()
  const { ready, live, loadError, reloadAll, db } = useData()
  const [menu, setMenu] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => { setMenu(false); window.scrollTo(0, 0) }, [pathname])
  const waiting = db.profiles.filter((p) => p.status === 'pending').length
  return (
    <div className="shell">
      <header className="topbar">
        <button className="icon-btn menu-btn" aria-label="Menu" onClick={() => setMenu(!menu)}><Menu size={20} /></button>
        <Link to="/" className="brand" aria-label="ZXN Work Management, go to Home Page"><Logo /><b>ZXN WORK MANAGEMENT</b></Link>
        <nav className="topnav" aria-label="Main">{TOP.map(([to, l]) => <NavLink key={to} to={to} end={to === '/app'}>{l}</NavLink>)}</nav>
        <SearchBox /><Notifications /><UserMenu />
      </header>
      <aside className={menu ? 'sidebar open' : 'sidebar'}>
        <nav aria-label="Workspace">
          {NAV.map(([to, l, Icon]) => <NavLink key={to} to={to} end={to === '/app'}><Icon size={17} />{l}</NavLink>)}
          {me.role === 'admin' && <NavLink to="/app/admin"><ShieldCheck size={17} />Admin Panel{waiting > 0 && <em>{waiting}</em>}</NavLink>}
        </nav>
        <div className="side-foot"><span className={live ? 'pill' : 'pill warn'}><Zap size={12} />{live ? 'Live' : 'Reconnecting'}</span></div>
      </aside>
      {menu && <div className="scrim" onClick={() => setMenu(false)} />}
      <main className="content">
        {loadError && <div className="notice bad">Could not load the latest data: {loadError} <button className="btn small" onClick={() => void reloadAll()}>Try again</button></div>}
        {ready ? <Outlet /> : !loadError && <Spinner />}
      </main>
    </div>
  )
}
