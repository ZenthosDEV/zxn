import { CheckCircle2, ListChecks, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ActivityItem } from '../../components/work'
import { Bar, Card, Empty, PageHead, Pill, Ring } from '../../components/ui'
import { useMe } from '../../lib/auth'
import { useData } from '../../lib/data'
import type { Task } from '../../lib/types'
import { dayKey, fmtDate, isOverdue, label, progress } from '../../lib/util'

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good Morning' : h < 18 ? 'Good Afternoon' : 'Good Evening' }

export function Overview() {
  const me = useMe()
  const { db, projectTasks, project } = useData()
  const current = db.projects.filter((p) => !p.archived_at)
  const active = current.filter((p) => p.status === 'active'), completed = current.filter((p) => p.status === 'completed')
  const all = progress(db.tasks), pending = db.tasks.filter((t) => t.status !== 'completed' && !project(t.project_id)?.archived_at)
  const urgent = pending.filter((t) => t.priority === 'high' || t.priority === 'urgent').length
  const upcoming = pending.filter((t) => t.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!)).slice(0, 6)
  const pctOf = (n: number) => (current.length ? Math.round((n / current.length) * 100) : 0)
  return (
    <>
      <PageHead title={`${greeting()}, ${me.full_name}.`} sub="Let's work together. Here's what's happening across your projects." />
      <div className="tiles">
        <Link to="/app/projects" className="card tile"><span>Active Projects<TrendingUp size={17} /></span><strong>{active.length}</strong><small>{active.length} of {current.length} projects</small><Bar pct={pctOf(active.length)} name="Active share of projects" /></Link>
        <Link to="/app/projects?view=completed" className="card tile"><span>Completed Projects<CheckCircle2 size={17} /></span><strong>{completed.length}</strong><small>{pctOf(completed.length)}% of all projects</small><Bar pct={pctOf(completed.length)} name="Completed share of projects" /></Link>
        <div className="card tile"><span>Pending Tasks<ListChecks size={17} /></span><strong>{pending.length}</strong><small>{urgent} high priority · {pending.filter(isOverdue).length} overdue</small><Bar pct={all.total ? Math.round((pending.length / all.total) * 100) : 0} name="Pending share of tasks" /></div>
        <div className="card tile ring-tile"><div><span>Overall Progress</span><strong>{all.pct}%</strong><small>{all.done} of {all.total} tasks</small></div><Ring pct={all.pct} /></div>
      </div>
      <div className="cols">
        <div>
          <div className="cols even"><StatusChart tasks={db.tasks} /><CompletionChart tasks={db.tasks} /></div>
          <Card title="Recent Activity" action={<Link to="/app/activity" className="btn small">View all</Link>}>
            {db.activity.length ? db.activity.slice(0, 5).map((a) => <ActivityItem key={a.id} a={a} />) : <Empty>Activity appears here as the team works.</Empty>}
          </Card>
        </div>
        <div>
          <Card title="Project Progress">
            {current.length ? current.filter((p) => p.status !== 'completed').concat(completed).slice(0, 8).map((p) => { const g = progress(projectTasks(p.id)); return (
              <Link key={p.id} to={`/app/projects/${p.id}`} className="prog-row"><div className="split"><b>{p.name}</b><span>{g.total ? `${g.pct}%` : 'No tasks'}</span></div><Bar pct={g.pct} name={`${p.name} progress`} /></Link>) })
              : <Empty>{me.role === 'admin' ? <Link to="/app/admin/projects">Create the first project</Link> : 'No projects yet.'}</Empty>}
          </Card>
          <Card title="Upcoming Tasks">
            {upcoming.length ? upcoming.map((t) => <Link key={t.id} to={`/app/projects/${t.project_id}`} className="up-row"><div><b>{t.title}</b><small className={isOverdue(t) ? 'late' : ''}>{project(t.project_id)?.name} · {isOverdue(t) ? 'Overdue ' : ''}{fmtDate(t.due_date!)}</small></div><Pill s={t.priority} /></Link>) : <Empty>No pending tasks have a due date.</Empty>}
          </Card>
        </div>
      </div>
    </>
  )
}

const ORDER = ['completed', 'review', 'in_progress', 'on_hold', 'blocked', 'todo'] as const
function StatusChart({ tasks }: { tasks: Task[] }) {
  const rows = ORDER.map((s) => ({ s, n: tasks.filter((t) => t.status === s).length }))
  return (
    <Card title="Tasks by Status">
      {tasks.length ? <>
        <div className="seg" aria-hidden>{rows.filter((r) => r.n).map((r) => <i key={r.s} className={`c-${r.s}`} style={{ flexGrow: r.n }} title={`${label(r.s)}: ${r.n}`} />)}</div>
        <table className="legend"><caption className="sr">Tasks by status</caption><tbody>{rows.map((r) => <tr key={r.s}><th scope="row"><i className={`c-${r.s}`} />{label(r.s)}</th><td>{r.n}</td><td>{Math.round((r.n / tasks.length) * 100)}%</td></tr>)}</tbody></table>
      </> : <Empty>No tasks yet.</Empty>}
    </Card>
  )
}

function CompletionChart({ tasks }: { tasks: Task[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const counts = new Map<string, number>()
  tasks.forEach((t) => { if (t.completed_at) { const k = dayKey(new Date(t.completed_at)); counts.set(k, (counts.get(k) ?? 0) + 1) } })
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 13 + i); return { k: dayKey(d), n: counts.get(dayKey(d)) ?? 0 } })
  const max = Math.max(1, ...days.map((d) => d.n)), total = days.reduce((a, d) => a + d.n, 0)
  const short = (k: string) => new Date(`${k}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return (
    <Card title="Tasks Completed" action={<small>Last 14 days</small>}>
      <p className="chart-note">{hover === null ? `${total} completed` : `${short(days[hover].k)}: ${days[hover].n} completed`}</p>
      <div className="columns" onMouseLeave={() => setHover(null)}>
        <span className="ymax">{max}</span>
        {days.map((d, i) => <button key={d.k} type="button" aria-label={`${short(d.k)}: ${d.n} completed`} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}><i style={{ height: `${(d.n / max) * 100}%` }} /></button>)}
      </div>
      <div className="split axis"><small>{short(days[0].k)}</small><small>Today</small></div>
    </Card>
  )
}
