import { Pencil, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useMe } from '../lib/auth'
import { useData } from '../lib/data'
import { supabase } from '../lib/supabase'
import type { Activity, Project, ReviewStatus, Task, WorkUpdate } from '../lib/types'
import { removeImages } from '../lib/upload'
import { fmtDate, fmtDateTime, isOverdue, label, progress, taskKey } from '../lib/util'
import { MemberSelect, PRIORITIES, TASK_STATUSES, TaskForm, UpdateForm } from './forms'
import { ProjectMenu } from './ProjectMenu'
import { RoleBadge } from './RoleBadge'
import { Shots } from './Shots'
import { ProjectTimes, TimelineButton } from './Timeline'
import { Avatar, Bar, ConfirmButton, Empty, Pill, PillSelect } from './ui'

/** Editable task board. Admins edit everything; members edit the status of their own tasks. */
export function TaskTable({ tasks, showProject }: { tasks: Task[]; showProject?: boolean }) {
  const me = useMe()
  const { run, project, member } = useData()
  const [edit, setEdit] = useState<Task | null>(null)
  const admin = me.role === 'admin'
  const save = (t: Task, patch: Partial<Task>) => run(() => supabase.from('tasks').update(patch).eq('id', t.id), 'Task updated', ['tasks', 'activity', 'requests', 'project_members'])
  if (!tasks.length) return <Empty>No tasks here yet.</Empty>
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Task</th>{showProject && <th>Project</th>}<th>Assignee</th><th>Status</th><th>Priority</th><th>Due</th>{admin && <th><span className="sr">Actions</span></th>}</tr></thead>
        <tbody>{tasks.map((t) => (
          <tr key={t.id}>
            <td><b>{t.title}</b><small>{taskKey(t, project(t.project_id))}{t.description && ` · ${t.description.slice(0, 90)}`}</small></td>
            {showProject && <td><Link to={`/app/projects/${t.project_id}`}>{project(t.project_id)?.name}</Link></td>}
            <td>{admin ? <MemberSelect name={`Assignee for ${t.title}`} value={t.assignee_id ?? ''} onChange={(v) => void save(t, { assignee_id: v || null })} /> : member(t.assignee_id)?.full_name ?? 'Unassigned'}</td>
            <td><div className="status-cell">{admin || t.assignee_id === me.id ? <PillSelect name={`Status of ${t.title}`} value={t.status} options={TASK_STATUSES} text={t.status === 'on_hold' ? { in_progress: 'Resume' } : undefined} onChange={(v) => void save(t, { status: v as Task['status'] })} /> : <Pill s={t.status} />}<TimelineButton task={t} /></div></td>
            <td>{admin ? <PillSelect name={`Priority of ${t.title}`} value={t.priority} options={PRIORITIES} onChange={(v) => void save(t, { priority: v as Task['priority'] })} /> : <Pill s={t.priority} />}</td>
            <td className={isOverdue(t) ? 'late' : ''}>{t.due_date ? fmtDate(t.due_date) : '–'}{isOverdue(t) && <small>Overdue</small>}</td>
            {admin && <td className="actions"><button className="icon-btn" aria-label={`Edit ${t.title}`} onClick={() => setEdit(t)}><Pencil size={15} /></button>
              <ConfirmButton className="icon-btn" name={`Delete ${t.title}`} action="Delete task" question={`Delete “${t.title}”? This changes project progress and cannot be undone.`} onConfirm={() => run(() => supabase.from('tasks').delete().eq('id', t.id), 'Task deleted', ['tasks', 'work_updates', 'requests', 'report_tasks'])}><Trash2 size={15} /></ConfirmButton></td>}
          </tr>))}
        </tbody>
      </table>
      {edit && <TaskForm task={edit} onClose={() => setEdit(null)} />}
    </div>
  )
}

export function ProjectCard({ p }: { p: Project }) {
  const admin = useMe().role === 'admin' && p.status === 'completed'
  const { projectTasks, projectTeam } = useData()
  const g = progress(projectTasks(p.id)), team = projectTeam(p.id)
  return (
    <div className={admin ? 'card-wrap has-menu' : 'card-wrap'}><Link to={`/app/projects/${p.id}`} className="card project-card">
      <div className="split"><div><h3>{p.name}</h3><small>Code name: {p.code_name}</small></div><Pill s={p.status} /></div>
      {p.description && <p className="clamp">{p.description}</p>}
      <div className="split"><span>{g.total ? `${g.done} of ${g.total} tasks completed` : 'No tasks yet'}</span><b>{g.pct}%</b></div>
      <Bar pct={g.pct} name={`${p.name} progress`} />
      <ProjectTimes p={p} />
      <div className="stack">{team.slice(0, 6).map((m) => <Avatar key={m.id} name={m.full_name} path={m.avatar_path} size={26} />)}{team.length > 6 && <small>+{team.length - 6}</small>}{!team.length && <small>No members assigned</small>}</div>
    </Link>{admin && <ProjectMenu p={p} />}</div>
  )
}

/** One submitted work update, used in the feed, My Work and the admin review queue. */
export function UpdateItem({ u, children }: { u: WorkUpdate; children?: ReactNode }) {
  const me = useMe()
  const { member, project, task, run } = useData()
  const m = member(u.user_id), p = project(u.project_id), t = task(u.task_id)
  const [edit, setEdit] = useState(false)
  const canDelete = me.role === 'admin' || (u.user_id === me.id && u.review_status === 'pending')
  return (
    <article className="item">
      <Avatar name={m?.full_name ?? 'Former member'} path={m?.avatar_path ?? null} />
      <div className="item-main">
        <div className="meta"><b>{m?.full_name ?? 'Former member'}</b> <RoleBadge role={m?.team_role} /> · <Link to={`/app/projects/${u.project_id}`}>{p?.name}</Link> · <time dateTime={u.created_at}>{fmtDateTime(u.created_at)}</time>{u.edited_at && <span title={`Edited ${fmtDateTime(u.edited_at)}`}> · Edited</span>}</div>
        <p className="body">{u.body}</p>
        <Shots paths={u.screenshots} />
        {u.review_note && u.review_status !== 'pending' && <p className="note">Review note: {u.review_note}</p>}
        {children}
      </div>
      <div className="item-side"><Pill s={u.status} />{t && <small title={t.title}>{taskKey(t, p)}</small>}
        {u.review_status === 'changes_requested' && <small>{label(u.review_status)}</small>}{u.is_public && <small>On Home Page</small>}{u.public_hidden && <small>Removed from Home Page</small>}
        <div className="item-tools"><TimelineButton update={u} />{u.user_id === me.id && <button className="icon-btn" aria-label="Edit update" title="Edit update" onClick={() => setEdit(true)}><Pencil size={14} /></button>}
        {canDelete && <ConfirmButton className="icon-btn" name="Delete update" action="Delete update" question="Delete this work update and its screenshots? The task keeps its current status." onConfirm={() => run(async () => { const r = await supabase.from('work_updates').delete().eq('id', u.id); if (!r.error) await removeImages('screenshots', u.screenshots); return r }, 'Update deleted', ['work_updates', 'activity'])}><Trash2 size={14} /></ConfirmButton>}</div>
      </div>
      {edit && <UpdateForm update={u} onClose={() => setEdit(false)} />}
    </article>
  )
}

export function ActivityItem({ a }: { a: Activity }) {
  const { member, project, task, db } = useData()
  const u = a.update_id ? db.work_updates.find((x) => x.id === a.update_id) : undefined
  if (u) return <UpdateItem u={u} />
  const name = member(a.user_id)?.full_name ?? 'Workspace'
  return (
    <article className="item slim">
      <Avatar name={name} path={member(a.user_id)?.avatar_path ?? null} />
      <div className="item-main"><div className="meta"><b>{name}</b> <RoleBadge role={member(a.user_id)?.team_role} /> · <Link to={`/app/projects/${a.project_id}`}>{project(a.project_id)?.name}</Link> · <time dateTime={a.created_at}>{fmtDateTime(a.created_at)}</time></div><p className="body">{a.summary}</p></div>
      <div className="item-side"><Pill s={a.status} /><TimelineButton task={task(a.task_id)} project={project(a.project_id)} /></div>
    </article>
  )
}

/** Admin feedback. Reports are approved; work updates are already published, so they only get change requests. */
export function ReviewControls({ table, id, status, note }: { table: 'work_updates' | 'reports'; id: string; status: ReviewStatus; note: string }) {
  const { run } = useData()
  const [text, setText] = useState(note)
  const act = (review_status: ReviewStatus) => run(() => supabase.from(table).update({ review_status, review_note: text.trim() }).eq('id', id), review_status === 'approved' ? 'Approved' : review_status === 'pending' ? 'Request withdrawn' : 'Changes requested', [table, 'tasks', 'requests'])
  return (
    <div className="review">
      <input value={text} placeholder="Review note (optional)" aria-label="Review note" maxLength={1000} onChange={(e) => setText(e.target.value)} />
      {table === 'reports' && <button className="btn small" disabled={status === 'approved' && text === note} onClick={() => void act('approved')}>Approve</button>}
      <button className="btn small" disabled={status === 'changes_requested' && text === note} onClick={() => void act('changes_requested')}>Request changes</button>
      {table === 'work_updates' && status === 'changes_requested' && <button className="btn small" onClick={() => void act('pending')}>Withdraw request</button>}
    </div>
  )
}
