import { MessageSquare, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { MemberSelect, RequestForm } from '../../components/forms'
import { Avatar, Card, ConfirmButton, Empty, PageHead, Pill, PillSelect } from '../../components/ui'
import { useMe } from '../../lib/auth'
import { useData } from '../../lib/data'
import { supabase } from '../../lib/supabase'
import type { RequestKind, RequestStatus, WorkRequest } from '../../lib/types'
import { ago, fmtDate, isOverdue, label, taskKey } from '../../lib/util'

const TITLES = { work: ['Work Requests', 'Ask a teammate to take on new work.'], change: ['Change Requests', 'Modifications, improvements and bug fixes to existing work.'] } as const

export const Requests = ({ kind }: { kind: RequestKind }) => <><PageHead title={TITLES[kind][0]} sub={TITLES[kind][1]} /><RequestList key={kind} kind={kind} /></>

export function RequestList({ kind }: { kind: RequestKind }) {
  const me = useMe()
  const { db } = useData()
  const [view, setView] = useState('open')
  const [creating, setCreating] = useState(false)
  const all = db.requests.filter((r) => r.kind === kind)
  const closed = (r: WorkRequest) => r.status === 'completed' || r.status === 'declined'
  const views: [string, string, WorkRequest[]][] = [['open', 'Active', all.filter((r) => !closed(r))], ['me', 'Assigned to me', all.filter((r) => r.assignee_id === me.id)], ['sent', 'Created by me', all.filter((r) => r.created_by === me.id)], ['closed', 'Closed', all.filter(closed)]]
  const list = views.find((v) => v[0] === view)![2]
  return (
    <>
      <div className="split wrap"><div className="tabs">{views.map(([k, l, r]) => <button key={k} className={view === k ? 'active' : ''} onClick={() => setView(k)}>{l}<em>{r.length}</em></button>)}</div>
        <button className="btn primary small" disabled={!db.projects.length} onClick={() => setCreating(true)}><Plus size={15} />New {kind} request</button></div>
      <Card>{list.length ? list.map((r) => <RequestItem key={r.id} r={r} />) : <Empty>No requests here.</Empty>}</Card>
      {creating && <RequestForm kind={kind} onClose={() => setCreating(false)} />}
    </>
  )
}

function RequestItem({ r }: { r: WorkRequest }) {
  const me = useMe()
  const { db, run, project, member, task } = useData()
  const [open, setOpen] = useState(false)
  const [edit, setEdit] = useState(false)
  const [text, setText] = useState('')
  const admin = me.role === 'admin', mine = r.assignee_id === me.id, creator = r.created_by === me.id
  const replies = db.request_responses.filter((x) => x.request_id === r.id)
  const t = task(r.task_id), related = task(r.related_task_id)
  const save = (patch: Partial<WorkRequest>) => run(() => supabase.from('requests').update(patch).eq('id', r.id), 'Request updated', ['requests', 'tasks', 'activity', 'project_members'])
  const respond = async () => { if (text.trim() && await run(() => supabase.from('request_responses').insert({ request_id: r.id, body: text.trim() }), 'Response sent', ['request_responses'])) setText('') }
  // Once work has started the request is backed by a task, so it can no longer be reopened or declined.
  const options: RequestStatus[] = r.task_id ? ['accepted', 'in_progress', 'completed'] : ['open', 'accepted', 'in_progress', 'completed', 'declined']
  return (
    <article className="item">
      <Avatar name={member(r.assignee_id)?.full_name ?? '?'} path={member(r.assignee_id)?.avatar_path ?? null} />
      <div className="item-main">
        <div className="meta"><b>{r.title}</b>{r.change_type && <Pill s={r.change_type} />}</div>
        <p className="body">{r.description}</p>
        <div className="meta"><Link to={`/app/projects/${r.project_id}`}>{project(r.project_id)?.name}</Link> · {r.assignee_id ? `Assigned to ${member(r.assignee_id)?.full_name ?? 'former member'}` : 'Not assigned'} · From {member(r.created_by)?.full_name ?? 'former member'} · {ago(r.created_at)}
          {r.deadline && <span className={isOverdue({ due_date: r.status === 'declined' ? null : r.deadline, status: r.status }) ? 'late' : ''}> · Due {fmtDate(r.deadline)}</span>}{related && ` · Changes ${taskKey(related, project(r.project_id))}`}{t && ` · Task ${taskKey(t, project(r.project_id))}`}</div>
        <div className="row">
          {mine && r.status === 'open' && <><button className="btn small primary" onClick={() => void save({ status: 'accepted' })}>Accept</button><button className="btn small" onClick={() => void save({ status: 'declined' })}>Decline</button></>}
          {admin && !r.assignee_id && <MemberSelect name="Assign member" none="Assign member…" value="" onChange={(v) => v && void save({ assignee_id: v })} />}
          <button className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}><MessageSquare size={14} />{replies.length ? `${replies.length} ${replies.length === 1 ? 'response' : 'responses'}` : 'Respond'}</button>
          {(admin || (creator && r.status === 'open')) && <><button className="btn small" onClick={() => setEdit(true)}>Edit</button><ConfirmButton action="Delete request" question={`Delete “${r.title}”? Any task it created stays in the project.`} onConfirm={() => run(() => supabase.from('requests').delete().eq('id', r.id), 'Request deleted', ['requests', 'request_responses'])}>Delete</ConfirmButton></>}
        </div>
        {open && <div className="thread">{replies.map((x) => <p key={x.id}><b>{member(x.user_id)?.full_name ?? 'Former member'}</b> <small>{ago(x.created_at)}</small><br />{x.body}</p>)}
          <form className="review" onSubmit={(e) => { e.preventDefault(); void respond() }}><input value={text} maxLength={2000} placeholder="Write a response…" aria-label="Response" onChange={(e) => setText(e.target.value)} /><button className="btn small" disabled={!text.trim()}>Send</button></form></div>}
      </div>
      <div className="item-side">{admin || mine ? <PillSelect name={`Status of ${r.title}`} value={r.status} options={options} onChange={(v) => void save({ status: v as RequestStatus })} /> : <Pill s={r.status} />}<small>{label(r.priority)} priority</small></div>
      {edit && <RequestForm kind={r.kind} request={r} onClose={() => setEdit(false)} />}
    </article>
  )
}
