import { UpdateComposer } from '../../components/forms'
import { ProjectCard, TaskTable, UpdateItem } from '../../components/work'
import { Bar, Card, Empty, PageHead } from '../../components/ui'
import { useMe } from '../../lib/auth'
import { useData } from '../../lib/data'
import { progress } from '../../lib/util'

export function MyWork() {
  const me = useMe()
  const { db, myProjects } = useData()
  const tasks = db.tasks.filter((t) => t.assignee_id === me.id), g = progress(tasks)
  const mine = db.work_updates.filter((u) => u.user_id === me.id)
  return (
    <>
      <PageHead title="My Work" sub="Your assigned projects and tasks, and the updates you have submitted." />
      <Card title="Submit a work update"><UpdateComposer /></Card>
      <Card title="My tasks" action={<div className="mini"><Bar pct={g.pct} name="My progress" /><small>{g.pct}% · {g.done}/{g.total}</small></div>}>
        <TaskTable showProject tasks={[...tasks].sort((a, b) => Number(a.status === 'completed') - Number(b.status === 'completed') || (a.due_date ?? '9').localeCompare(b.due_date ?? '9'))} />
      </Card>
      <h2 className="section">My projects</h2>
      {myProjects.length ? <div className="cards">{myProjects.map((p) => <ProjectCard key={p.id} p={p} />)}</div> : <Card><Empty>You are not assigned to a project yet.</Empty></Card>}
      <Card title="My submissions">{mine.length ? mine.map((u) => <UpdateItem key={u.id} u={u} />) : <Empty>Updates you submit are listed here.</Empty>}</Card>
    </>
  )
}
