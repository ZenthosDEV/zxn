import { Archive, ArchiveRestore, MoreVertical, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useData } from '../lib/data'
import { supabase } from '../lib/supabase'
import type { Project } from '../lib/types'
import { removeImages } from '../lib/upload'
import { FormModal, usePopover } from './ui'

/** Row Level Security skips rows the caller may not change without an error, so an empty result means nothing happened. */
const mustChange = (r: { data: unknown[] | null; error: { message: string } | null }) =>
  r.error || r.data?.length ? r : { error: { message: 'Nothing changed. The project may already be gone, or you no longer have Admin access.' } }

export function DeleteProject({ p, onClose }: { p: Project; onClose: () => void }) {
  const { db, run } = useData()
  const of = (list: { project_id: string }[]) => list.filter((x) => x.project_id === p.id).length
  const parts = ([[of(db.tasks), 'task'], [of(db.work_updates), 'work update'], [of(db.reports), 'report'], [of(db.requests), 'request'], [of(db.story_entries), 'story entry', 'story entries']] as [number, string, string?][])
    .filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : many ?? `${one}s`}`)
  const remove = () => run(async () => {
    const shots = [...db.work_updates, ...db.reports].filter((x) => x.project_id === p.id).flatMap((x) => x.screenshots)
    const r = mustChange(await supabase.from('projects').delete().eq('id', p.id).select('id'))
    // Files go last, so a refused delete never loses a screenshot.
    if (!r.error) for (let i = 0; i < shots.length; i += 500) await removeImages('screenshots', shots.slice(i, i + 500))
    return r
  }, 'Project deleted', ['projects', 'project_members', 'tasks', 'work_updates', 'story_entries', 'requests', 'request_responses', 'reports', 'report_tasks', 'activity', 'notifications'])
  return (
    <FormModal title="Delete project permanently?" submit="Delete project" danger onClose={onClose} onSubmit={remove}>
      <p>“{p.name}” will be deleted{parts.length ? ` with ${parts.join(', ')}` : ''}, its activity history and its screenshots.</p>
      <p>This cannot be undone.{p.status === 'completed' && !p.archived_at && ' To keep the records, archive the project instead.'}</p>
    </FormModal>
  )
}

/** Admin actions for a completed project card. */
export function ProjectMenu({ p }: { p: Project }) {
  const { run } = useData()
  const { open, setOpen, ref } = usePopover()
  const [deleting, setDeleting] = useState(false)
  const archive = () => {
    setOpen(false)
    void run(async () => mustChange(await supabase.from('projects').update({ archived_at: p.archived_at ? null : new Date().toISOString() }).eq('id', p.id).select('id')),
      p.archived_at ? 'Project restored to Completed' : 'Project archived', ['projects', 'activity'])
  }
  return (
    <div className="pop-wrap card-menu" ref={ref}>
      <button type="button" className="icon-btn" aria-label={`Actions for ${p.name}`} aria-expanded={open} onClick={() => setOpen(!open)}><MoreVertical size={18} /></button>
      {open && <div className="popover right">
        <button type="button" onClick={archive}>{p.archived_at ? <ArchiveRestore size={15} /> : <Archive size={15} />}{p.archived_at ? 'Restore Project' : 'Archive Project'}</button>
        <button type="button" className="danger" onClick={() => { setOpen(false); setDeleting(true) }}><Trash2 size={15} />Delete Project</button>
      </div>}
      {deleting && <DeleteProject p={p} onClose={() => setDeleting(false)} />}
    </div>
  )
}
