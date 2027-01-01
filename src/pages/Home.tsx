import { ArrowRight, Download, Radio, Sparkle } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { Ambient } from '../components/Ambient'
import { Avatar, Bar, Empty, Logo, Pill, Spinner } from '../components/ui'
import { useAuth } from '../lib/auth'
import { useInstall } from '../lib/install'
import { supabase } from '../lib/supabase'
import type { PublicUpdate } from '../lib/types'
import { fmtDateTime } from '../lib/util'

export function PublicShell({ children, className = '' }: { children: ReactNode; className?: string }) {
  const { session } = useAuth()
  return (
    <div className={`public ${className}`}>
      <Ambient />
      <header className="pub-head"><Link to="/" className="brand"><Logo /><b>ZXN</b><span>WORK<br />MANAGEMENT</span></Link>
        <nav aria-label="Main"><NavLink to="/" end>Home</NavLink><NavLink to="/projects">Projects</NavLink></nav>
        <Link to={session ? '/app' : '/join'} className="btn primary">{session ? 'Open Workspace' : 'Join Workspace'}</Link></header>
      {children}
    </div>
  )
}

/** The latest shared update of each member, six at most. The database picks them and refuses anyone who is not an approved member. */
function useTeamFeed() {
  const [items, setItems] = useState<PublicUpdate[] | null>(null)
  const [live, setLive] = useState(false)
  const [failed, setFailed] = useState(false)
  const turn = useRef(0)
  const load = useCallback(async () => {
    const mine = ++turn.current
    const { data, error } = await supabase.rpc('home_feed')
    if (mine !== turn.current) return // a newer request is already on its way
    setFailed(!!error)
    if (data) setItems(data as PublicUpdate[])
  }, [])
  useEffect(() => {
    void load()
    const ch = supabase.channel('team-feed').on('postgres_changes', { event: '*', schema: 'public', table: 'public_feed' }, () => void load())
      .subscribe((s) => { setLive(s === 'SUBSCRIBED'); if (s === 'SUBSCRIBED') void load() })
    const t = setInterval(load, 60_000) // backup in case the live connection drops
    return () => { clearInterval(t); void supabase.removeChannel(ch) }
  }, [load])
  return { items, live, failed }
}

function TeamFeed() {
  const { items, live, failed } = useTeamFeed()
  return (
    <section className="feed" aria-label="Live team updates">
      <p className={live ? 'live' : 'live off'}><Radio size={14} />{live ? 'Live team updates' : 'Connecting to live updates'}</p>
      {items === null && !failed && <Spinner />}
      {failed && !items && <div className="feed-card"><Empty>Live updates are unavailable right now.</Empty></div>}
      {items?.length === 0 && <div className="feed-card"><Empty>No updates yet. Updates members choose to share will appear here.</Empty></div>}
      {!!items?.length && <div className="feed-list"><span className="rail"><i /><i /></span>
        {items.map((u, i) => (
          <div key={u.id} className="feed-slot" style={{ animationDelay: `${i * 90}ms` }}>
            <article className="feed-card"><Avatar name={u.member_name} path={u.avatar_path} size={34} />
              <div><div className="split"><b>{u.member_name}</b><time dateTime={u.created_at}>{fmtDateTime(u.created_at)}</time></div><p>{u.body}</p><div className="split"><small>{u.project_name}</small><Pill s={u.status} /></div></div></article>
          </div>))}</div>}
    </section>
  )
}

export function Home() {
  const { session, profile } = useAuth()
  const install = useInstall()
  const member = profile?.status === 'approved'
  return (
    <PublicShell className="home">
      <main className={member ? 'hero' : 'hero solo'}>
        <div className="hero-copy">
          <p className="eyebrow"><Sparkle size={14} />The next generation of team collaboration</p>
          <h1>Let’s Work Together.</h1>
          <p className="lead">One workspace. One team. Endless possibilities.</p>
          <p className="sub">Manage projects, share ideas, track progress and bring your team’s vision to life.</p>
          <div className="row"><Link to={session ? '/app' : '/join'} className="btn primary big">Get Started <ArrowRight size={18} /></Link><Link to="/projects" className="btn big">Explore Projects</Link>{install && <button type="button" className="btn big" onClick={install}><Download size={17} />Install App</button>}</div>
        </div>
        {member && <TeamFeed key={profile.id} />}
      </main>
    </PublicShell>
  )
}

interface PublicProject { id: string; name: string; description: string; status: string; total_tasks: number; completed_tasks: number }
export function PublicProjects() {
  const [list, setList] = useState<PublicProject[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => { void supabase.rpc('public_projects').then(({ data, error }) => { setFailed(!!error); setList((data as PublicProject[]) ?? []) }) }, [])
  return (
    <PublicShell>
      <main className="pub-main"><h1>Projects</h1><p className="sub">What the team is building. Progress comes straight from completed tasks.</p>
        {!list ? <Spinner /> : list.length ? <div className="cards">{list.map((p) => { const pct = p.total_tasks ? Math.round((p.completed_tasks / p.total_tasks) * 100) : 0; return (
          <article key={p.id} className="card project-card"><div className="split"><h3>{p.name}</h3><Pill s={p.status} /></div>{p.description && <p>{p.description}</p>}<div className="split"><span>{p.total_tasks ? 'Development progress' : 'No tasks yet'}</span><b>{pct}%</b></div><Bar pct={pct} name={`${p.name} progress`} /></article>) })}</div>
          : <div className="card"><Empty>{failed ? 'Projects are unavailable right now.' : 'No projects are public yet.'}</Empty></div>}
      </main>
    </PublicShell>
  )
}
