import { useState } from 'react'
import { useAuth, useMe } from '../lib/auth'
import { useData } from '../lib/data'
import { isRemotePicture, supabase } from '../lib/supabase'
import type { Priority, Project, RequestKind, Story, Task, WorkRequest, WorkUpdate } from '../lib/types'
import { checkImage, removeImages, uploadImages } from '../lib/upload'
import { fromLocalInput, label, taskKey, toLocalInput } from '../lib/util'
import { AvatarCropper } from './AvatarCropper'
import { RoleBadge, TeamRoleSelect } from './RoleBadge'
import { ShotPicker } from './Shots'
import { useToast } from './Toast'
import { Avatar, Field, FormModal } from './ui'

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const
export const TASK_STATUSES = ['todo', 'in_progress', 'on_hold', 'review', 'blocked', 'completed'] as const
const CHANGE_TYPES = ['modification', 'improvement', 'bug_fix'] as const

const Options = ({ of }: { of: readonly string[] }) => <>{of.map((o) => <option key={o} value={o}>{label(o)}</option>)}</>

export function MemberSelect({ value, onChange, none = 'Unassigned', required, name }: { value: string; onChange: (v: string) => void; none?: string; required?: boolean; name?: string }) {
  const { team } = useData()
  return <select value={value} required={required} aria-label={name} onChange={(e) => onChange(e.target.value)}><option value="">{none}</option>{team.map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}</select>
}
/** Archived projects take no new work, so they are offered only where `all` is set, such as history filters. */
export function ProjectSelect({ value, onChange, list, required, none = 'Select project', all }: { value: string; onChange: (v: string) => void; list: Project[]; required?: boolean; none?: string; all?: boolean }) {
  return <select value={value} required={required} aria-label="Project" onChange={(e) => onChange(e.target.value)}><option value="">{none}</option>{(all ? list : list.filter((p) => !p.archived_at || p.id === value)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
}

export function ProjectForm({ project, onClose }: { project?: Project; onClose: () => void }) {
  const { run, team, projectTeam } = useData()
  const before = project ? projectTeam(project.id).map((m) => m.id) : []
  const [f, setF] = useState({ name: project?.name ?? '', code_name: project?.code_name ?? '', description: project?.description ?? '', status: project?.status ?? 'active', starts_at: project ? (project.starts_at ? toLocalInput(new Date(project.starts_at)) : '') : toLocalInput(new Date()), due_date: project?.due_date ?? '', is_public: project?.is_public ?? false })
  const [members, setMembers] = useState<string[]>(before)
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p })
  const save = () => run(async () => {
    const row = { ...f, name: f.name.trim(), code_name: f.code_name.trim(), starts_at: f.starts_at ? fromLocalInput(f.starts_at) : null, due_date: f.due_date || null }
    const q = project ? supabase.from('projects').update(row).eq('id', project.id) : supabase.from('projects').insert(row)
    const { data, error } = await q.select('id').single()
    if (error) return { error }
    const add = members.filter((m) => !before.includes(m)), drop = before.filter((m) => !members.includes(m))
    if (add.length) { const r = await supabase.from('project_members').insert(add.map((user_id) => ({ project_id: data.id, user_id }))); if (r.error) return r }
    if (drop.length) return supabase.from('project_members').delete().eq('project_id', data.id).in('user_id', drop)
    return { error: null }
  }, project ? 'Project saved' : 'Project created', ['projects', 'project_members', 'tasks', 'activity'])
  return (
    <FormModal title={project ? 'Edit project' : 'New project'} submit={project ? 'Save project' : 'Create project'} onClose={onClose} onSubmit={save}>
      <div className="grid2">
        <Field label="Project name"><input required maxLength={120} value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Code name"><input required maxLength={60} value={f.code_name} onChange={(e) => set({ code_name: e.target.value })} /></Field>
        <Field label="Start date and time"><input type="datetime-local" max="9999-12-31T23:59" value={f.starts_at} onChange={(e) => set({ starts_at: e.target.value })} /></Field>
        <Field label="Due date"><input type="date" value={f.due_date} onChange={(e) => set({ due_date: e.target.value })} /></Field>
      </div>
      <Field label="Status" hint="Start time is in Sri Lanka time. The completion time is recorded when you choose Completed."><select value={f.status} onChange={(e) => set({ status: e.target.value as Project['status'] })}><Options of={['active', 'on_hold', 'completed']} /></select></Field>
      <Field label="Description"><textarea rows={3} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
      <fieldset><legend>Assigned members</legend>
        <div className="checks">{team.map((m) => <label key={m.id}><input type="checkbox" checked={members.includes(m.id)} onChange={(e) => setMembers(e.target.checked ? [...members, m.id] : members.filter((x) => x !== m.id))} />{m.full_name}</label>)}</div>
        {before.some((m) => !members.includes(m)) && <small>Removing a member unassigns their unfinished tasks in this project.</small>}
      </fieldset>
      <label className="check"><input type="checkbox" checked={f.is_public} onChange={(e) => set({ is_public: e.target.checked })} />Show publicly: name, description, status and progress only</label>
    </FormModal>
  )
}

export function TaskForm({ task, projectId, onClose }: { task?: Task; projectId?: string; onClose: () => void }) {
  const { run, db } = useData()
  const [f, setF] = useState({ project_id: task?.project_id ?? projectId ?? '', title: task?.title ?? '', description: task?.description ?? '', assignee_id: task?.assignee_id ?? '', status: task?.status ?? 'todo', priority: task?.priority ?? 'normal', due_date: task?.due_date ?? '' })
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p })
  const save = () => {
    const row = { ...f, title: f.title.trim(), assignee_id: f.assignee_id || null, due_date: f.due_date || null }
    return run(() => (task ? supabase.from('tasks').update(row).eq('id', task.id) : supabase.from('tasks').insert(row)), task ? 'Task saved' : 'Task created', ['tasks', 'project_members', 'activity', 'requests'])
  }
  return (
    <FormModal title={task ? 'Edit task' : 'New task'} submit={task ? 'Save task' : 'Create task'} onClose={onClose} onSubmit={save}>
      <Field label="Title"><input required maxLength={200} value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <div className="grid2">
        {!task && !projectId && <Field label="Project"><ProjectSelect required list={db.projects} value={f.project_id} onChange={(v) => set({ project_id: v })} /></Field>}
        <Field label="Assignee"><MemberSelect value={f.assignee_id} onChange={(v) => set({ assignee_id: v })} /></Field>
        <Field label="Priority"><select value={f.priority} onChange={(e) => set({ priority: e.target.value as Priority })}><Options of={PRIORITIES} /></select></Field>
        <Field label="Status"><select value={f.status} onChange={(e) => set({ status: e.target.value as Task['status'] })}><Options of={TASK_STATUSES} /></select></Field>
        <Field label="Due date"><input type="date" value={f.due_date} onChange={(e) => set({ due_date: e.target.value })} /></Field>
      </div>
      <Field label="Description"><textarea rows={4} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
    </FormModal>
  )
}

export function StoryForm({ story, projectId, onClose }: { story?: Story; projectId?: string; onClose: () => void }) {
  const { run, db } = useData()
  const [f, setF] = useState({ project_id: story?.project_id ?? projectId ?? '', chapter_title: story?.chapter_title ?? '', version: story?.version ?? '1.0', content: story?.content ?? '', status: story?.status ?? 'draft' })
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p })
  const save = () => run(() => (story ? supabase.from('story_entries').update(f).eq('id', story.id) : supabase.from('story_entries').insert(f)), f.status === 'published' ? 'Story entry published' : 'Draft saved', ['story_entries', 'activity'])
  return (
    <FormModal wide title={story ? 'Edit story entry' : 'New story entry'} submit={f.status === 'published' ? 'Save and publish' : 'Save draft'} onClose={onClose} onSubmit={save}>
      <div className="grid2">
        <Field label="Project"><ProjectSelect required list={db.projects} value={f.project_id} onChange={(v) => set({ project_id: v })} /></Field>
        <Field label="Chapter title"><input required maxLength={160} value={f.chapter_title} onChange={(e) => set({ chapter_title: e.target.value })} /></Field>
        <Field label="Story version"><input required maxLength={20} value={f.version} onChange={(e) => set({ version: e.target.value })} /></Field>
        <Field label="Visibility"><select value={f.status} onChange={(e) => set({ status: e.target.value as Story['status'] })}><option value="draft">Draft (admins only)</option><option value="published">Published to team</option></select></Field>
      </div>
      <Field label="Story text"><textarea required rows={14} value={f.content} onChange={(e) => set({ content: e.target.value })} /></Field>
    </FormModal>
  )
}

export function RequestForm({ kind, request, onClose }: { kind: RequestKind; request?: WorkRequest; onClose: () => void }) {
  const { run, db, project } = useData()
  const [f, setF] = useState({ project_id: request?.project_id ?? '', title: request?.title ?? '', description: request?.description ?? '', assignee_id: request?.assignee_id ?? '', priority: request?.priority ?? 'normal', deadline: request?.deadline ?? '', change_type: request?.change_type ?? 'modification', related_task_id: request?.related_task_id ?? '' })
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p })
  const save = () => {
    const row = { ...f, kind, title: f.title.trim(), assignee_id: f.assignee_id || null, deadline: f.deadline || null, change_type: kind === 'change' ? f.change_type : null, related_task_id: f.related_task_id || null }
    return run(() => (request ? supabase.from('requests').update(row).eq('id', request.id) : supabase.from('requests').insert(row)), request ? 'Request saved' : 'Request sent', ['requests', 'activity', 'tasks'])
  }
  return (
    <FormModal title={`${request ? 'Edit' : 'New'} ${kind} request`} submit={request ? 'Save request' : 'Send request'} onClose={onClose} onSubmit={save}>
      <Field label="Title"><input required maxLength={200} value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <div className="grid2">
        {!request && <Field label="Project"><ProjectSelect required list={db.projects.filter((p) => p.status !== 'completed' || kind === 'change')} value={f.project_id} onChange={(v) => set({ project_id: v, related_task_id: '' })} /></Field>}
        <Field label={kind === 'work' ? 'Assignee' : 'Assigned member'}><MemberSelect required={kind === 'work'} none={kind === 'work' ? 'Select member' : 'Let an admin assign'} value={f.assignee_id} onChange={(v) => set({ assignee_id: v })} /></Field>
        {kind === 'change' && <>
          <Field label="Change type"><select value={f.change_type} onChange={(e) => set({ change_type: e.target.value as typeof f.change_type })}><Options of={CHANGE_TYPES} /></select></Field>
          <Field label="Existing task (optional)"><select value={f.related_task_id} disabled={!f.project_id} onChange={(e) => set({ related_task_id: e.target.value })}><option value="">None</option>{db.tasks.filter((t) => t.project_id === f.project_id).map((t) => <option key={t.id} value={t.id}>{taskKey(t, project(t.project_id))} {t.title}</option>)}</select></Field>
        </>}
        <Field label="Priority"><select value={f.priority} onChange={(e) => set({ priority: e.target.value as Priority })}><Options of={PRIORITIES} /></select></Field>
        <Field label="Deadline"><input type="date" value={f.deadline} onChange={(e) => set({ deadline: e.target.value })} /></Field>
      </div>
      <Field label={kind === 'work' ? 'Task description' : 'What should change'}><textarea required rows={4} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
    </FormModal>
  )
}

export function ReportForm({ onClose }: { onClose: () => void }) {
  const me = useMe()
  const { run, db, myProjects, project } = useData()
  const [f, setF] = useState({ project_id: '', description: '', completed: '', pending: '' })
  const [links, setLinks] = useState<Record<string, 'done' | 'pending' | ''>>({})
  const [files, setFiles] = useState<File[]>([])
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p })
  const tasks = db.tasks.filter((t) => t.project_id === f.project_id && t.assignee_id === me.id)
  const pick = (k: string) => Object.keys(links).filter((id) => links[id] === k)
  const save = () => run(async () => {
    const paths = await uploadImages('screenshots', me.id, files)
    const r = await supabase.rpc('submit_report', { p_project: f.project_id, p_description: f.description.trim(), p_completed: f.completed.trim(), p_pending: f.pending.trim(), p_screenshots: paths, p_completed_tasks: pick('done'), p_pending_tasks: pick('pending') })
    if (r.error) await removeImages('screenshots', paths)
    return r
  }, 'Report submitted', ['reports', 'report_tasks', 'tasks', 'activity', 'requests'])
  return (
    <FormModal title="Submit work report" submit="Submit report" onClose={onClose} onSubmit={save}>
      <Field label="Project"><ProjectSelect required list={me.role === 'admin' ? db.projects : myProjects} value={f.project_id} onChange={(v) => { set({ project_id: v }); setLinks({}) }} /></Field>
      <Field label="Description"><textarea required rows={3} maxLength={8000} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
      <div className="grid2">
        <Field label="Completed work"><textarea rows={3} value={f.completed} onChange={(e) => set({ completed: e.target.value })} /></Field>
        <Field label="Pending work"><textarea rows={3} value={f.pending} onChange={(e) => set({ pending: e.target.value })} /></Field>
      </div>
      {f.project_id && <fieldset><legend>Your tasks in this report</legend>
        {tasks.length ? tasks.map((t) => <div key={t.id} className="link-row"><span>{taskKey(t, project(t.project_id))} {t.title}</span>
          <select aria-label={`Report status for ${t.title}`} value={links[t.id] ?? ''} onChange={(e) => setLinks({ ...links, [t.id]: e.target.value as 'done' })}><option value="">Not included</option><option value="done">Completed</option>{t.status !== 'completed' && <option value="pending">Still pending</option>}</select></div>)
          : <small>You have no tasks assigned in this project.</small>}
        <small>Marking a task completed updates the same task, so progress counts it once.</small>
      </fieldset>}
      <ShotPicker files={files} onChange={setFiles} />
    </FormModal>
  )
}

const PUBLIC_NOTE = 'Signed-in team members see your latest shared update there. Visitors see nothing.'

export function UpdateComposer() {
  const me = useMe()
  const { run, db, myProjects, project } = useData()
  const [f, setF] = useState({ body: '', project_id: '', task_id: '', status: 'in_progress' })
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p })
  const list = (me.role === 'admin' ? db.projects : myProjects).filter((p) => !p.archived_at)
  const tasks = db.tasks.filter((t) => t.project_id === f.project_id && t.assignee_id === me.id)
  if (!list.length) return <p className="empty">You can post updates once an admin adds you to a project.</p>
  const send = async () => {
    setBusy(true)
    const ok = await run(async () => {
      const screenshots = await uploadImages('screenshots', me.id, files)
      const r = await supabase.from('work_updates').insert({ body: f.body.trim(), project_id: f.project_id, task_id: f.task_id || null, status: f.status, screenshots })
      if (r.error) await removeImages('screenshots', screenshots)
      return r
    }, 'Update posted and live on the Home Page', ['work_updates', 'activity', 'tasks', 'requests'])
    setBusy(false)
    if (ok) { set({ body: '' }); setFiles([]) }
  }
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); if (f.body.trim()) void send() }}>
      <textarea rows={2} required maxLength={4000} placeholder="Share a project update…" aria-label="Work update" value={f.body} onChange={(e) => set({ body: e.target.value })} />
      <div className="composer-row">
        <ProjectSelect required list={list} value={f.project_id} onChange={(v) => set({ project_id: v, task_id: '' })} />
        <select aria-label="Task" value={f.task_id} disabled={!f.project_id} onChange={(e) => set({ task_id: e.target.value })}><option value="">No specific task</option>{tasks.map((t) => <option key={t.id} value={t.id}>{taskKey(t, project(t.project_id))} {t.title}</option>)}</select>
        <select aria-label="Status" value={f.status} onChange={(e) => set({ status: e.target.value })}><Options of={TASK_STATUSES.slice(1)} /></select>
        <ShotPicker files={files} onChange={setFiles} />
        <button className="btn primary" disabled={busy}>{busy ? 'Posting…' : 'Post Update'}</button>
      </div>
      {f.task_id && <small>The selected task will be set to “{label(f.status)}”.</small>}
    </form>
  )
}

/** Authors can correct an update. The server keeps its submission time and records the edit. */
export function UpdateForm({ update: u, onClose }: { update: WorkUpdate; onClose: () => void }) {
  const { run } = useData()
  const [body, setBody] = useState(u.body)
  const [status, setStatus] = useState(u.status)
  const [share, setShare] = useState(u.public_requested)
  const save = async () => !!body.trim() && run(() => supabase.from('work_updates').update({ body: body.trim(), status, public_requested: share }).eq('id', u.id), 'Update saved', ['work_updates', 'activity', 'tasks', 'requests'])
  return (
    <FormModal title="Edit update" submit="Save changes" onClose={onClose} onSubmit={save}>
      <Field label="Update"><textarea rows={5} required maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <Field label="Status"><select value={status} onChange={(e) => setStatus(e.target.value as WorkUpdate['status'])}><Options of={TASK_STATUSES.slice(1)} /></select></Field>
      {u.public_hidden ? <small>An admin removed this update from the Home Page.</small> : <><label className="check"><input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />Show on Home Page</label>{share && <small>{PUBLIC_NOTE}</small>}</>}
      <small>The original submission time stays the same.</small>
    </FormModal>
  )
}

export function ProfileForm({ onClose }: { onClose: () => void }) {
  const me = useMe()
  const { reload } = useAuth()
  const { run } = useData()
  const toast = useToast()
  const admin = me.role === 'admin'
  const [name, setName] = useState(me.full_name)
  const [teamRole, setTeamRole] = useState(me.team_role ?? null)
  const [picked, setPicked] = useState<File | null>(null)
  const save = () => run(async () => {
    const r = await supabase.from('profiles').update({ full_name: name.trim(), ...(admin && teamRole !== (me.team_role ?? null) ? { team_role: teamRole } : {}) }).eq('id', me.id)
    if (!r.error) await reload()
    return r
  }, 'Profile saved', ['profiles'])
  const savePicture = (file: File) => run(async () => {
    const [avatar_path] = await uploadImages('avatars', me.id, [file])
    const r = await supabase.from('profiles').update({ avatar_path }).eq('id', me.id)
    await removeImages('avatars', [r.error ? avatar_path : me.avatar_path].filter((p) => p !== null && !isRemotePicture(p)) as string[])
    if (!r.error) await reload()
    return r
  }, 'Profile picture updated', ['profiles'])
  const choose = (f?: File) => {
    if (!f) return
    // The crop is saved as a small JPEG, so the original may be larger than the storage limit.
    const bad = f.type === 'image/gif' ? 'Use PNG, JPG or WebP' : checkImage(f, 20)
    bad ? toast(bad, 'error') : setPicked(f)
  }
  // The cropper sits outside the form: React would otherwise pass its events up to the profile dialog.
  return (
    <>
      <FormModal title="Your profile" submit="Save profile" onClose={onClose} onSubmit={save}>
        <div className="row profile-top"><Avatar name={name || '?'} path={me.avatar_path} size={84} />
          <div><RoleBadge role={me.team_role} /><label className="btn small">{me.avatar_path ? 'Change picture' : 'Add picture'}<input className="sr" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} /></label></div></div>
        <Field label="Name"><input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {admin ? <Field label="Team role"><TeamRoleSelect value={teamRole} onChange={setTeamRole} /></Field> : <small>{me.team_role ? 'An admin can change your team role.' : 'No team role yet. An admin can assign one.'}</small>}
      </FormModal>
      {picked && <AvatarCropper file={picked} onClose={() => setPicked(null)} onSave={savePicture} />}
    </>
  )
}
