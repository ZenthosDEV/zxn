import { Plus } from 'lucide-react'
import { DeleteProject } from '../../components/ProjectMenu'
import { useEffect, useState } from 'react'
import { Link, NavLink, useParams } from 'react-router-dom'
import { ProjectForm, StoryForm, TaskForm } from '../../components/forms'
import { ReviewControls, TaskTable, UpdateItem } from '../../components/work'
import { TeamRoleSelect } from '../../components/RoleBadge'
import { Avatar, Bar, Card, ConfirmButton, Empty, PageHead, Pill } from '../../components/ui'
import { useMe } from '../../lib/auth'
import { useData } from '../../lib/data'
import { supabase } from '../../lib/supabase'
import type { Profile, Project } from '../../lib/types'
import { fmtDate, progress } from '../../lib/util'
import { ReportItem } from './Reports'
import { RequestList } from './Requests'
import { StoryBoard } from './Stories'

const TABS = [['members', 'Members'], ['projects', 'Projects'], ['tasks', 'Tasks'], ['submissions', 'Submissions'], ['home', 'Home Page'], ['reports', 'Reports'], ['stories', 'Stories'], ['work', 'Work requests'], ['changes', 'Change requests']] as const

export function Admin() {
  const { tab = 'members' } = useParams()
  const { db } = useData()
  const count: Record<string, number> = {
    members: db.profiles.filter((p) => p.status === 'pending').length,
    reports: db.reports.filter((r) => r.review_status === 'pending').length,
    work: db.requests.filter((r) => r.kind === 'work' && r.status === 'open').length,
    changes: db.requests.filter((r) => r.kind === 'change' && r.status === 'open').length,
  }
  return (
    <>
      <PageHead title="Admin Panel" sub="Manage members, projects, reviews and what the public can see." />
      <nav className="tabs" aria-label="Admin sections">{TABS.map(([k, l]) => <NavLink key={k} to={`/app/admin/${k}`} className={tab === k ? 'active' : ''}>{l}{!!count[k] && <em>{count[k]}</em>}</NavLink>)}</nav>
      {tab === 'members' && <Members />}
      {tab === 'projects' && <Projects />}
      {tab === 'tasks' && <Tasks />}
      {tab === 'submissions' && <Submissions />}
      {tab === 'home' && <HomeControl />}
      {tab === 'reports' && <Card title="Work reports">{db.reports.length ? db.reports.map((r) => <ReportItem key={r.id} r={r} review />) : <Empty>No reports submitted yet.</Empty>}</Card>}
      {tab === 'stories' && <Stories />}
      {tab === 'work' && <RequestList kind="work" />}
      {tab === 'changes' && <RequestList kind="change" />}
    </>
  )
}

function Members() {
  const me = useMe()
  const { db, run } = useData()
  const [emails, setEmails] = useState<Record<string, string>>({})
  const n = db.profiles.length
  useEffect(() => { void supabase.rpc('member_emails').then(({ data }) => setEmails(Object.fromEntries((data ?? []).map((r: { id: string; email: string }) => [r.id, r.email])))) }, [n])
  const save = (p: Profile, patch: Partial<Profile>, msg: string) => run(() => supabase.from('profiles').update(patch).eq('id', p.id), msg, ['profiles'])
  const order = { pending: 0, approved: 1, suspended: 2 }
  return (
    <Card title="Workspace members">
      <div className="table-wrap"><table>
        <thead><tr><th>Member</th><th>Joined</th><th>Status</th><th>Team role</th><th>Access</th><th>Actions</th></tr></thead>
        <tbody>{[...db.profiles].sort((a, b) => order[a.status] - order[b.status]).map((p) => (
          <tr key={p.id}>
            <td><div className="row"><Avatar name={p.full_name} path={p.avatar_path} size={32} /><div><b>{p.full_name}</b><small>{emails[p.id]}{!p.team_role && p.title && ` · ${p.title}`}</small></div></div></td>
            <td>{fmtDate(p.created_at)}</td><td><Pill s={p.status} /></td>
            <td><TeamRoleSelect name={`Team role for ${p.full_name}`} value={p.team_role ?? null} onChange={(team_role) => void save(p, { team_role }, 'Team role updated')} /></td>
            <td><select aria-label={`Access for ${p.full_name}`} value={p.role} disabled={p.id === me.id || p.status !== 'approved'} onChange={(e) => void save(p, { role: e.target.value as Profile['role'] }, 'Access updated')}><option value="member">Team Member</option><option value="admin">Admin</option></select></td>
            <td><div className="row">{p.status !== 'approved' && <button className="btn small primary" onClick={() => void save(p, { status: 'approved' }, `${p.full_name} approved`)}>{p.status === 'pending' ? 'Approve' : 'Restore'}</button>}
              {p.status !== 'suspended' && p.id !== me.id && <ConfirmButton action={p.status === 'pending' ? 'Decline' : 'Suspend'} question={`${p.full_name} will have no access to the workspace until you restore it.`} onConfirm={() => save(p, { status: 'suspended', role: 'member' }, 'Access removed')}>{p.status === 'pending' ? 'Decline' : 'Suspend'}</ConfirmButton>}</div></td>
          </tr>))}</tbody>
      </table></div>
    </Card>
  )
}

function Projects() {
  const { db, projectTasks, projectTeam } = useData()
  const [form, setForm] = useState<Project | true | null>(null)
  const [gone, setGone] = useState<Project | null>(null)
  return (
    <Card title="Projects" action={<button className="btn primary small" onClick={() => setForm(true)}><Plus size={15} />New project</button>}>
      {db.projects.length ? <div className="table-wrap"><table>
        <thead><tr><th>Project</th><th>Status</th><th>Members</th><th>Progress</th><th>Public</th><th>Actions</th></tr></thead>
        <tbody>{db.projects.map((p) => { const g = progress(projectTasks(p.id)); return (
          <tr key={p.id}><td><Link to={`/app/projects/${p.id}`}><b>{p.name}</b></Link><small>{p.code_name}</small></td><td><Pill s={p.archived_at ? 'archived' : p.status} /></td><td>{projectTeam(p.id).length}</td>
            <td><div className="mini"><Bar pct={g.pct} name={`${p.name} progress`} /><small>{g.pct}% · {g.done}/{g.total}</small></div></td><td>{p.is_public && !p.archived_at ? 'Yes' : 'No'}</td>
            <td><div className="row"><button className="btn small" onClick={() => setForm(p)}>Edit</button><button className="btn small danger" onClick={() => setGone(p)}>Delete</button></div></td></tr>) })}</tbody>
      </table></div> : <Empty>No projects yet. Create the first one.</Empty>}
      {form && <ProjectForm project={form === true ? undefined : form} onClose={() => setForm(null)} />}
      {gone && <DeleteProject p={gone} onClose={() => setGone(null)} />}
    </Card>
  )
}

function Tasks() {
  const { db } = useData()
  const [open, setOpen] = useState(false)
  return (
    <Card title="All tasks" action={<button className="btn primary small" disabled={!db.projects.length} onClick={() => setOpen(true)}><Plus size={15} />New task</button>}>
      <TaskTable tasks={db.tasks} showProject />{open && <TaskForm onClose={() => setOpen(false)} />}
    </Card>
  )
}

function Submissions() {
  const { db } = useData()
  const [open, setOpen] = useState(false)
  const list = db.work_updates.filter((u) => !open || u.review_status === 'changes_requested')
  return (
    <Card title="Work submissions" action={<label className="check"><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />Only changes requested</label>}>
      <p className="hint">Updates appear as soon as members submit them. You can request changes or delete an update here.</p>
      {list.length ? list.map((u) => <UpdateItem key={u.id} u={u}><ReviewControls table="work_updates" id={u.id} status={u.review_status} note={u.review_note} /></UpdateItem>) : <Empty>{open ? 'No updates are waiting for changes.' : 'No updates submitted yet.'}</Empty>}
    </Card>
  )
}

function HomeControl() {
  const { db, run, project } = useData()
  const list = db.work_updates.filter((u) => u.public_requested || u.is_public)
  const [all, setAll] = useState(false)
  const rows = all ? db.work_updates : list
  const set = (id: string, is_public: boolean) => run(() => supabase.from('work_updates').update({ is_public }).eq('id', id), is_public ? 'Now on the Home Page' : 'Removed from the Home Page', ['work_updates'])
  return (
    <Card title="Home Page updates" action={<label className="check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Show every update</label>}>
      <p className="hint">Updates that members share appear on the Home Page at once, for signed-in members only. It shows the latest one from each of six members. If you remove a member’s latest, their previous shared update takes its place. The project name shows only if that project is public.</p>
      {rows.length ? rows.map((u) => <UpdateItem key={u.id} u={u}><div className="row">
        <button className={`btn small ${u.is_public ? '' : 'primary'}`} onClick={() => void set(u.id, !u.is_public)}>{u.is_public ? 'Remove from Home Page' : 'Publish to Home Page'}</button>
        {!project(u.project_id)?.is_public && <small>Will show as “Private project”</small>}</div></UpdateItem>) : <Empty>No member has shared an update on the Home Page.</Empty>}
    </Card>
  )
}

function Stories() {
  const { db } = useData()
  const [open, setOpen] = useState(false)
  return <><div className="row end"><button className="btn primary small" disabled={!db.projects.length} onClick={() => setOpen(true)}><Plus size={15} />New story entry</button></div><StoryBoard />{open && <StoryForm onClose={() => setOpen(false)} />}</>
}
