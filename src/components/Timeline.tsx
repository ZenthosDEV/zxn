import { Clock } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useData } from '../lib/data'
import type { Project, StatusEvent, Task, WorkUpdate } from '../lib/types'
import { fmtDateTime, fmtDuration, heldTime, label, span, taskKey } from '../lib/util'
import { Empty, Modal, tone } from './ui'

const STARTED = ['in_progress', 'review', 'blocked']

/** What happened, in words. Leaving On Hold after work began counts as resuming. */
function stepName(e: StatusEvent, begun: boolean) {
  const name = e.status === 'todo' ? 'Pending' : label(e.status)
  if (e.status === 'todo' || e.status === 'on_hold' || e.status === 'completed') return name
  const change = e.from_status === 'completed' ? 'Reopened' : e.from_status === 'on_hold' && begun ? 'Resumed' : ''
  return !change ? name : e.status === 'in_progress' || e.status === 'active' ? change : `${change} · ${name}`
}

interface Shown { title: string; start: string | null; startLabel?: string; end: string | null; done: boolean; events: StatusEvent[] }

function TimelineModal({ shown, onClose }: { shown: Shown; onClose: () => void }) {
  const { member } = useData()
  const { title, start, startLabel = 'Started', end, done, events } = shown
  const [now, setNow] = useState(Date.now())
  useEffect(() => { if (done) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [done])
  const total = span(start, end, now), held = start ? heldTime(events, start, end, now) : 0
  const soFar = done ? '' : ' so far'
  return (
    <Modal title="Timeline" onClose={onClose}>
      <p className="tl-title">{title}</p>
      <dl className="tl-facts">
        <div><dt>{startLabel}</dt><dd>{start ? fmtDateTime(start) : done ? 'Not recorded' : 'Not started'}</dd></div>
        <div><dt>Completed</dt><dd>{end ? fmtDateTime(end) : 'Not completed'}</dd></div>
        <div><dt>Total duration</dt><dd>{total === null ? '–' : fmtDuration(total) + soFar}</dd></div>
        <div><dt>Excluding On Hold</dt><dd>{total === null ? '–' : fmtDuration(total - held) + soFar}</dd></div>
      </dl>
      <h3>Status history</h3>
      {events.length ? <ol className="tl">{events.map((e, i) => (
        <li key={e.id} className={tone(e.status)}><b>{stepName(e, events.slice(0, i).some((x) => STARTED.includes(x.status) || x.status === 'active'))}</b>
          <small><time dateTime={e.created_at}>{fmtDateTime(e.created_at)}</time>{e.user_id && ` · ${member(e.user_id)?.full_name ?? 'Former member'}`}</small></li>))}</ol>
        : <Empty>Status changes are recorded here from now on.</Empty>}
      <p className="tl-zone">Times are in Sri Lanka time.</p>
    </Modal>
  )
}

/** Clock button for a task, a work update or a project. An update linked to a task shows that task's timeline. */
export function TimelineButton({ task, update, project }: { task?: Task; update?: WorkUpdate; project?: Project }) {
  const data = useData()
  const [open, setOpen] = useState(false)
  const t = task ?? data.task(update?.task_id ?? null)
  const build = (): Shown | null => {
    const all = data.db.status_events
    if (t) return { title: `${taskKey(t, data.project(t.project_id))} ${t.title}`, start: t.started_at, end: t.completed_at, done: t.status === 'completed', events: all.filter((e) => e.task_id === t.id) }
    if (update) {
      const events = all.filter((e) => e.update_id === update.id), done = update.status === 'completed'
      return { title: update.body.length > 90 ? `${update.body.slice(0, 90)}…` : update.body, start: events.find((e) => STARTED.includes(e.status))?.created_at ?? null, end: done ? events.findLast((e) => e.status === 'completed')?.created_at ?? null : null, done, events }
    }
    return project ? { title: project.name, ...projectTimes(project), done: project.status === 'completed', events: all.filter((e) => e.project_id === project.id && !e.task_id && !e.update_id) } : null
  }
  const shown = open ? build() : null
  const name = t ? `Timeline of ${t.title}` : update ? 'Timeline of this update' : `Timeline of ${project?.name ?? 'project'}`
  return (
    <>
      <button type="button" className="icon-btn" aria-label={name} title="Timeline" onClick={() => setOpen(true)}><Clock size={14} /></button>
      {shown && <TimelineModal shown={shown} onClose={() => setOpen(false)} />}
    </>
  )
}

/** Projects without a chosen start are measured from when they were created, and say so. */
const projectTimes = (p: Project) => ({ start: p.starts_at ?? p.created_at, startLabel: p.starts_at ? (+new Date(p.starts_at) > Date.now() ? 'Starts' : 'Started') : 'Created', end: p.completed_at })

export function ProjectTimes({ p }: { p: Project }) {
  const { start, startLabel, end } = projectTimes(p), total = span(start, end, Date.now())
  return (
    <dl className="times">
      <div><dt>{startLabel}</dt><dd>{fmtDateTime(start)}</dd></div>
      {end && <div><dt>Completed</dt><dd>{fmtDateTime(end)}</dd></div>}
      <div><dt>Duration</dt><dd>{total === null ? 'Not started' : fmtDuration(total) + (end ? '' : ' so far')}</dd></div>
    </dl>
  )
}
