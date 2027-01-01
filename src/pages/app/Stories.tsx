import { BookOpen, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { StoryForm } from '../../components/forms'
import { Card, ConfirmButton, Empty, Modal, PageHead, Pill } from '../../components/ui'
import { useMe } from '../../lib/auth'
import { useData } from '../../lib/data'
import { supabase } from '../../lib/supabase'
import type { Story } from '../../lib/types'
import { fmtDate } from '../../lib/util'

export function Stories() {
  const me = useMe()
  const { db } = useData()
  const [open, setOpen] = useState(false)
  return (
    <>
      <PageHead title="Story Updates" sub="Story entries for each project, in the order they were written.">{me.role === 'admin' && <button className="btn primary" disabled={!db.projects.length} onClick={() => setOpen(true)}><Plus size={16} />New story entry</button>}</PageHead>
      <StoryBoard />
      {me.role === 'admin' && open && <StoryForm onClose={() => setOpen(false)} />}
    </>
  )
}

/** Entries grouped by project. The open entry lives in the URL so it can be linked and survives refresh. */
export function StoryBoard() {
  const me = useMe()
  const { db, project, member, run } = useData()
  const [params, setParams] = useSearchParams()
  const [edit, setEdit] = useState<Story | null>(null)
  const admin = me.role === 'admin'
  const groups = db.projects.map((p) => ({ p, list: db.story_entries.filter((s) => s.project_id === p.id) })).filter((g) => g.list.length)
  const cur = db.story_entries.find((s) => s.id === params.get('entry'))
  const chain = cur ? db.story_entries.filter((s) => s.project_id === cur.project_id) : []
  const at = cur ? chain.indexOf(cur) : -1
  const open = (s: Story) => setParams({ entry: s.id })
  return (
    <>
      {groups.length ? groups.map(({ p, list }) => (
        <Card key={p.id} title={<>{p.name} <small>Code name: {p.code_name}</small></>} action={<small>{list.length} {list.length === 1 ? 'entry' : 'entries'}</small>}>
          {list.map((s, i) => (
            <div key={s.id} className="story-row"><button className="story-open" onClick={() => open(s)}><span className="num">{i + 1}</span><span><b>{s.chapter_title}</b><small>Version {s.version} · {fmtDate(s.created_at)}{member(s.created_by) && ` · ${member(s.created_by)!.full_name}`}</small></span></button>
              {admin && <div className="row"><Pill s={s.status} /><button className="btn small" onClick={() => setEdit(s)}>Edit</button>
                <button className="btn small" onClick={() => void run(() => supabase.from('story_entries').update({ status: s.status === 'draft' ? 'published' : 'draft' }).eq('id', s.id), s.status === 'draft' ? 'Published to the team' : 'Moved to drafts', ['story_entries', 'activity'])}>{s.status === 'draft' ? 'Publish' : 'Unpublish'}</button>
                <ConfirmButton action="Delete entry" question={`Delete “${s.chapter_title}”? This cannot be undone.`} onConfirm={() => run(() => supabase.from('story_entries').delete().eq('id', s.id), 'Story entry deleted', ['story_entries'])}>Delete</ConfirmButton></div>}
            </div>))}
        </Card>)) : <Card><Empty>No story entries published yet.</Empty></Card>}
      {cur && <Modal wide title={cur.chapter_title} onClose={() => setParams({})}>
        <p className="hint"><BookOpen size={14} /> {project(cur.project_id)?.name} · Code name: {project(cur.project_id)?.code_name} · Version {cur.version} · Entry {at + 1} of {chain.length} · {fmtDate(cur.created_at)}</p>
        <div className="reader">{cur.content}</div>
        <footer className="split"><button className="btn" disabled={at < 1} onClick={() => open(chain[at - 1])}><ChevronLeft size={16} />Previous</button><button className="btn" disabled={at >= chain.length - 1} onClick={() => open(chain[at + 1])}>Next<ChevronRight size={16} /></button></footer>
      </Modal>}
      {admin && edit && <StoryForm story={edit} onClose={() => setEdit(null)} />}
    </>
  )
}
