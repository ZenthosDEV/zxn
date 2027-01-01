import { Link } from 'react-router-dom'
import { RoleBadge } from '../../components/RoleBadge'
import { Avatar, Bar, PageHead } from '../../components/ui'
import { useData } from '../../lib/data'
import { progress } from '../../lib/util'

export function Team() {
  const { db, team, project, isOnline } = useData()
  return (
    <>
      <PageHead title="Team Members" sub={`${team.length} approved ${team.length === 1 ? 'member' : 'members'} · ${team.filter((m) => isOnline(m.id)).length} online now`} />
      <div className="cards">{team.map((m) => {
        const g = progress(db.tasks.filter((t) => t.assignee_id === m.id))
        const projects = db.project_members.filter((x) => x.user_id === m.id).map((x) => project(x.project_id)).filter((p) => p !== undefined)
        return (
          <article key={m.id} className="card project-card">
            <div className="row member"><Avatar name={m.full_name} path={m.avatar_path} size={48} online={isOnline(m.id)} /><div><h3>{m.full_name}</h3><RoleBadge role={m.team_role} /><small>{m.role === 'admin' && 'Admin · '}{isOnline(m.id) ? 'Online' : 'Offline'}</small></div></div>
            <div className="chips">{projects.length ? projects.map((p) => <Link key={p.id} to={`/app/projects/${p.id}`} className="pill">{p.name}</Link>) : <small>No assigned projects</small>}</div>
            <div className="split"><span>{g.total ? `${g.done} of ${g.total} tasks completed` : 'No assigned tasks'}</span><b>{g.pct}%</b></div><Bar pct={g.pct} name={`${m.full_name} progress`} />
            <Link to={`/app/activity?member=${m.id}`} className="btn small">View activity</Link>
          </article>)
      })}</div>
    </>
  )
}
