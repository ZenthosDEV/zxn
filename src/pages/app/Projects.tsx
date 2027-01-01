import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ProjectForm, TaskForm } from '../../components/forms'
import { ActivityItem, ProjectCard, TaskTable } from '../../components/work'
import { ProjectTimes, TimelineButton } from '../../components/Timeline'
import { RoleBadge } from '../../components/RoleBadge'
import { Avatar, Bar, Card, Empty, PageHead, Pill } from '../../components/ui'
import { useMe } from '../../lib/auth'
import { useData } from '../../lib/data'
import { fmtDate, label, progress } from '../../lib/util'

export function Projects() {
  const me = useMe()
  const { db } = useData()
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState(false)
  const view = params.get('view') ?? 'active'
  const groups = { active: db.projects.filter((p) => p.status !== 'completed'), completed: db.projects.filter((p) => p.status === 'completed' && !p.archived_at), archived: db.projects.filter((p) => p.archived_at) }
  const tab = view === 'completed' || view === 'archived' ? view : 'active', list = groups[tab]
  return (
    <>
      <PageHead title="Projects" sub="Every project, its team and its development progress.">{me.role === 'admin' && <button className="btn primary" onClick={() => setOpen(true)}><Plus size={16} />New project</button>}</PageHead>
      <div className="tabs">{(['active', 'completed', 'archived'] as const).filter((t) => t !== 'archived' || groups.archived.length || tab === t).map((t) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setParams(t === 'active' ? {} : { view: t })}>{label(t)}<em>{groups[t].length}</em></button>)}</div>
      {list.length ? <div className="cards">{list.map((p) => <ProjectCard key={p.id} p={p} />)}</div> : <Card><Empty>{`No ${tab} projects yet.`}</Empty></Card>}
      {open && <ProjectForm onClose={() => setOpen(false)} />}
    </>
  )
}

export function ProjectDetail() {
  const { id = '' } = useParams()
  const me = useMe()
  const { db, project, projectTasks, projectTeam } = useData()
  const [form, setForm] = useState<'project' | 'task' | null>(null)
  const p = project(id)
  if (!p) return <Card><Empty>This project does not exist or was deleted. <Link to="/app/projects">Back to projects</Link></Empty></Card>
  const tasks = projectTasks(id), g = progress(tasks), feed = db.activity.filter((a) => a.project_id === id).slice(0, 10)
  const admin = me.role === 'admin'
  return (
    <>
      <PageHead title={p.name} sub={`Code name: ${p.code_name}${p.due_date ? ` · Due ${fmtDate(p.due_date)}` : ''}`}><Pill s={p.status} />{p.archived_at && <Pill s="archived" />}<TimelineButton project={p} />{admin && <button className="btn" onClick={() => setForm('project')}><Pencil size={15} />Edit project</button>}</PageHead>
      <Card>{p.description && <p className="body">{p.description}</p>}<div className="split"><span>{g.total ? `${g.done} of ${g.total} tasks completed` : 'No tasks yet'}</span><b>{g.pct}%</b></div><Bar pct={g.pct} name="Development progress" /><ProjectTimes p={p} /></Card>
      <Card title="Tasks" action={admin && <button className="btn primary small" onClick={() => setForm('task')}><Plus size={15} />New task</button>}><TaskTable tasks={tasks} /></Card>
      <div className="cols">
        <Card title="Activity">{feed.length ? feed.map((a) => <ActivityItem key={a.id} a={a} />) : <Empty>No activity yet.</Empty>}</Card>
        <Card title="Team">{projectTeam(id).map((m) => { const t = progress(tasks.filter((x) => x.assignee_id === m.id)); return <div key={m.id} className="up-row"><div className="row"><Avatar name={m.full_name} path={m.avatar_path} size={30} /><div><b>{m.full_name}</b><RoleBadge role={m.team_role} /></div></div><small>{t.done}/{t.total} tasks</small></div> })}{!projectTeam(id).length && <Empty>No members assigned.</Empty>}</Card>
      </div>
      {form === 'project' && <ProjectForm project={p} onClose={() => setForm(null)} />}
      {form === 'task' && <TaskForm projectId={id} onClose={() => setForm(null)} />}
    </>
  )
}
