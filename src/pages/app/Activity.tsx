import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ProjectSelect, UpdateComposer } from '../../components/forms'
import { ActivityItem } from '../../components/work'
import { Avatar, Bar, Card, Empty, PageHead } from '../../components/ui'
import { useMe } from '../../lib/auth'
import { useData } from '../../lib/data'
import { label, progress } from '../../lib/util'

const VIEWS = [['all', 'All Activity'], ['mine', 'My Projects'], ['work', 'Work Submissions']] as const

export function ActivityPage() {
  const me = useMe()
  const { db, live, team, myProjects, projectTasks } = useData()
  const [params, setParams] = useSearchParams()
  const [limit, setLimit] = useState(25)
  const get = (k: string) => params.get(k) ?? ''
  const set = (k: string, v: string) => { const n = new URLSearchParams(params); v ? n.set(k, v) : n.delete(k); setParams(n, { replace: true }); setLimit(25) }
  const view = get('view') || 'all', own = view === 'mine', status = get('status')
  // My Projects is always about the signed-in user, whatever filters were chosen on another tab.
  const uid = own ? me.id : get('member'), choices = own ? myProjects : db.projects
  const pid = own && !choices.some((p) => p.id === get('project')) ? '' : get('project')
  const list = db.activity.filter((a) => (!pid || a.project_id === pid) && (!uid || a.user_id === uid) && (!status || a.status === status) && (view !== 'work' || a.kind === 'update'))
  const scoped = pid ? projectTasks(pid) : db.tasks
  const statuses = [...new Set(db.activity.map((a) => a.status))].sort()
  const members = team.filter((m) => !uid || m.id === uid).map((m) => ({ m, g: progress(scoped.filter((t) => t.assignee_id === m.id)) })).filter((x) => x.g.total)
  const projects = db.projects.filter((p) => (pid ? p.id === pid : !p.archived_at))
  return (
    <>
      <PageHead title="Project Activity" sub="Live work submissions and project history." />
      <div className="cols">
        <Card title="Project Activity Feed" action={<span className={live ? 'live' : 'live off'}>{live ? 'Live Updates' : 'Reconnecting'}</span>}>
          <div className="tabs inner">{VIEWS.map(([k, l]) => <button key={k} className={view === k ? 'active' : ''} onClick={() => set('view', k === 'all' ? '' : k)}>{l}</button>)}</div>
          <div className="filters">
            <ProjectSelect all none="All projects" list={choices} value={pid} onChange={(v) => set('project', v)} />
            {!own && <select aria-label="Member" value={uid} onChange={(e) => set('member', e.target.value)}><option value="">All members</option>{team.map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}</select>}
            <select aria-label="Status" value={status} onChange={(e) => set('status', e.target.value)}><option value="">All statuses</option>{statuses.map((s) => <option key={s} value={s}>{label(s)}</option>)}</select>
            {(pid || (!own && uid) || status) && <button className="btn small" onClick={() => setParams(view === 'all' ? {} : { view })}>Clear filters</button>}
          </div>
          {list.length ? list.slice(0, limit).map((a) => <ActivityItem key={a.id} a={a} />) : <Empty>{own && !pid && !status ? 'You have no activity yet.' : db.activity.length ? 'Nothing matches these filters.' : 'No activity yet.'}</Empty>}
          {list.length > limit && <button className="btn" onClick={() => setLimit(limit + 25)}>Show more</button>}
          <UpdateComposer />
        </Card>
        <div>
          <Card title="Project Progress">{projects.length ? projects.map((p) => { const g = progress(projectTasks(p.id)); return <div key={p.id} className="prog-row"><div className="split"><b>{p.name}</b><span>{g.pct}%</span></div><Bar pct={g.pct} name={`${p.name} progress`} /><small>{g.done} of {g.total} tasks</small></div> }) : <Empty>No projects yet.</Empty>}</Card>
          <Card title="Work Completion">{members.length ? members.map(({ m, g }) => <div key={m.id} className="prog-row"><div className="split"><span className="row"><Avatar name={m.full_name} path={m.avatar_path} size={24} /><b>{m.full_name}</b></span><span>{g.pct}%</span></div><Bar pct={g.pct} name={`${m.full_name} completion`} /><small>{g.done} of {g.total} tasks</small></div>) : <Empty>No assigned tasks in this view.</Empty>}</Card>
        </div>
      </div>
    </>
  )
}
