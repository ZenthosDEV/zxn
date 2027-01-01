import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ReportForm } from '../../components/forms'
import { ReviewControls } from '../../components/work'
import { Shots } from '../../components/Shots'
import { Avatar, Card, ConfirmButton, Empty, PageHead, Pill } from '../../components/ui'
import { useMe } from '../../lib/auth'
import { useData } from '../../lib/data'
import { supabase } from '../../lib/supabase'
import type { Report } from '../../lib/types'
import { removeImages } from '../../lib/upload'
import { fmtDateTime, label, progress, taskKey } from '../../lib/util'

export function Reports() {
  const me = useMe()
  const { db, myProjects } = useData()
  const [open, setOpen] = useState(false)
  const [mine, setMine] = useState(false)
  const can = (me.role === 'admin' ? db.projects : myProjects).some((p) => !p.archived_at)
  const list = db.reports.filter((r) => !mine || r.user_id === me.id)
  return (
    <>
      <PageHead title="Reports" sub="Project work reports, linked to the tasks they cover."><button className="btn primary" disabled={!can} title={can ? undefined : 'You need to be on a project first'} onClick={() => setOpen(true)}><Plus size={16} />Submit report</button></PageHead>
      <div className="tabs"><button className={mine ? '' : 'active'} onClick={() => setMine(false)}>All reports</button><button className={mine ? 'active' : ''} onClick={() => setMine(true)}>My reports</button></div>
      <Card>{list.length ? list.map((r) => <ReportItem key={r.id} r={r} review={me.role === 'admin'} />) : <Empty>No reports submitted yet.</Empty>}</Card>
      {open && <ReportForm onClose={() => setOpen(false)} />}
    </>
  )
}

export function ReportItem({ r, review }: { r: Report; review?: boolean }) {
  const me = useMe()
  const { db, member, project, task, run } = useData()
  const m = member(r.user_id), p = project(r.project_id)
  const links = db.report_tasks.filter((l) => l.report_id === r.id)
  const g = progress(db.tasks.filter((t) => t.project_id === r.project_id && t.assignee_id === r.user_id))
  return (
    <article className="item">
      <Avatar name={m?.full_name ?? 'Former member'} path={m?.avatar_path ?? null} />
      <div className="item-main">
        <div className="meta"><b>{m?.full_name ?? 'Former member'}</b> · <Link to={`/app/projects/${r.project_id}`}>{p?.name}</Link> · Submitted {fmtDateTime(r.submitted_at)}</div>
        <p className="body">{r.description}</p>
        {(r.completed_work || r.pending_work) && <div className="grid2 report-cols">{r.completed_work && <div><small>Completed work</small><p className="body">{r.completed_work}</p></div>}{r.pending_work && <div><small>Pending work</small><p className="body">{r.pending_work}</p></div>}</div>}
        {links.length > 0 && <div className="chips">{links.map((l) => { const t = task(l.task_id); return t && <span key={l.task_id} className="pill" title={`Reported as ${l.completed ? 'completed' : 'pending'}`}>{taskKey(t, p)} {t.title} · now {label(t.status).toLowerCase()}</span> })}</div>}
        <Shots paths={r.screenshots} />
        <small>Member progress on this project: {g.pct}% ({g.done} of {g.total} tasks)</small>
        {r.review_note && <p className="note">Review note: {r.review_note}</p>}
        {review && <ReviewControls table="reports" id={r.id} status={r.review_status} note={r.review_note} />}
      </div>
      <div className="item-side"><Pill s={r.review_status} text={r.review_status === 'pending' ? 'Awaiting review' : undefined} />
        {(me.role === 'admin' || (r.user_id === me.id && r.review_status === 'pending')) && <ConfirmButton className="icon-btn" name="Delete report" action="Delete report" question="Delete this report and its screenshots? Linked tasks are not changed." onConfirm={() => run(async () => { const x = await supabase.from('reports').delete().eq('id', r.id); if (!x.error) await removeImages('screenshots', r.screenshots); return x }, 'Report deleted', ['reports', 'report_tasks'])}><Trash2 size={14} /></ConfirmButton>}</div>
    </article>
  )
}
