import test from 'node:test'
import assert from 'node:assert/strict'
import { createDb, migrate } from './db.mjs'

const { db, as } = await createDb()
const q = (uid, sql, p) => as(uid, async (tx) => (await tx.query(sql, p)).rows)
const one = async (...a) => (await q(...a))[0]
const affected = (uid, sql, p) => as(uid, async (tx) => (await tx.query(sql, p)).affectedRows)
const signup = async (name, meta = {}) => (await db.query(`insert into auth.users(email, raw_user_meta_data) values($1,$2) returning id`, [`${name}@x.test`, { full_name: name, ...meta }])).rows[0].id
const taskStatus = async (id) => (await db.query('select status from tasks where id=$1', [id])).rows[0].status

const admin = await signup('Admin'), mia = await signup('Mia', { role: 'admin', status: 'approved' }), leo = await signup('Leo')
await db.query(`update profiles set role='admin', status='approved' where id=$1`, [admin])
let project, task, task2

test('signup cannot self-assign role; pending users see only themselves', async () => {
  const rows = await q(mia, 'select * from profiles')
  assert.equal(rows.length, 1); assert.equal(rows[0].role, 'member'); assert.equal(rows[0].status, 'pending')
  await assert.rejects(q(mia, `update profiles set status='approved' where id=$1`, [mia]), /Only an admin/)
  await assert.rejects(q(mia, `update profiles set role='admin' where id=$1`, [mia]), /Only an admin/)
})
test('admin approves members; last admin is protected', async () => {
  assert.equal(await affected(admin, `update profiles set status='approved' where id = any($1)`, [[mia, leo]]), 2)
  await assert.rejects(q(admin, `update profiles set role='member' where id=$1`, [admin]), /at least one admin/)
  assert.equal((await q(mia, 'select * from profiles')).length, 3)
  assert.equal((await q(mia, 'select * from member_emails()')).length, 0)
  assert.equal((await q(admin, 'select * from member_emails()')).length, 3)
})
test('only admins create projects and tasks', async () => {
  await assert.rejects(q(mia, `insert into projects(name,code_name) values('X','X')`), /row-level security/)
  project = (await one(admin, `insert into projects(name,code_name) values('Aegis','SHIELD') returning id`)).id
  task = (await one(admin, `insert into tasks(project_id,title,assignee_id) values($1,'Light',$2) returning id`, [project, mia])).id
  task2 = (await one(admin, `insert into tasks(project_id,title,assignee_id) values($1,'Rig',$2) returning id`, [project, mia])).id
  assert.equal((await q(mia, 'select * from project_members')).length, 1)
  await assert.rejects(q(mia, `insert into tasks(project_id,title) values($1,'no')`, [project]), /row-level security/)
})
test('members update status of own tasks only', async () => {
  assert.equal(await affected(mia, `update tasks set status='in_progress' where id=$1`, [task]), 1)
  await assert.rejects(q(mia, `update tasks set title='hack' where id=$1`, [task]), /only update task status/)
  assert.equal(await affected(leo, `update tasks set status='completed' where id=$1`, [task]), 0)
})
test('work updates sync tasks, activity and the public feed', async () => {
  await assert.rejects(q(leo, `insert into work_updates(project_id,body,status) values($1,'x','review')`, [project]), /row-level security/)
  await assert.rejects(q(mia, `insert into work_updates(project_id,body,status,user_id) values($1,'x','review',$2)`, [project, leo]), /row-level security/)
  const u = (await one(mia, `insert into work_updates(project_id,task_id,body,status,public_requested) values($1,$2,'done','completed',true) returning id`, [project, task])).id
  assert.equal(await taskStatus(task), 'completed')
  assert.equal((await q(leo, 'select * from activity where update_id=$1', [u])).length, 1)
  let f = await one(admin, 'select * from public_feed')
  assert.equal(f.member_name, 'Mia'); assert.equal(f.project_name, 'Private project')
  await q(admin, `update projects set is_public=true where id=$1`, [project])
  f = await one(admin, 'select * from public_feed'); assert.equal(f.project_name, 'Aegis')
  await q(admin, `update work_updates set is_public=false, review_status='changes_requested' where id=$1`, [u])
  assert.equal((await q(admin, 'select * from public_feed')).length, 0)
  assert.equal(await taskStatus(task), 'in_progress')
})
test('anonymous visitors can read nothing private', async () => {
  for (const t of ['profiles','presence','projects','project_members','tasks','work_updates','story_entries','requests','request_responses','reports','report_tasks','activity','notifications','status_events'])
    await assert.rejects(q(null, `select * from ${t}`), /permission denied/, t)
  await assert.rejects(q(null, 'select * from member_emails()'), /permission denied/)
  const p = await q(null, 'select * from public_projects()')
  assert.equal(p.length, 1); assert.ok(!('code_name' in p[0]))
})
test('story drafts are admin-only until published', async () => {
  const s = (await one(admin, `insert into story_entries(project_id,chapter_title) values($1,'Dawn') returning id`, [project])).id
  assert.equal((await q(mia, 'select * from story_entries')).length, 0)
  await assert.rejects(q(mia, `insert into story_entries(project_id,chapter_title) values($1,'x')`, [project]), /row-level security/)
  await q(admin, `update story_entries set status='published' where id=$1`, [s])
  assert.equal((await q(mia, 'select * from story_entries')).length, 1)
})
test('requests create one task and stay in sync both ways', async () => {
  const r = (await one(leo, `insert into requests(kind,project_id,title,assignee_id) values('work',$1,'Mix audio',$2) returning id`, [project, mia])).id
  await assert.rejects(q(leo, `update requests set status='completed' where id=$1`, [r]), /Only the assignee/)
  await q(mia, `update requests set status='accepted' where id=$1`, [r])
  const get = async () => (await db.query('select * from requests where id=$1', [r])).rows[0]
  const tid = (await get()).task_id
  assert.equal(await taskStatus(tid), 'todo')
  await q(mia, `update tasks set status='review' where id=$1`, [tid])
  assert.equal((await get()).status, 'in_progress'); assert.equal(await taskStatus(tid), 'review')
  await q(mia, `update requests set status='completed' where id=$1`, [r])
  assert.equal(await taskStatus(tid), 'completed')
  assert.equal(Number((await db.query(`select count(*) c from tasks where title='Mix audio'`)).rows[0].c), 1)
  await assert.rejects(q(mia, `update requests set status='declined' where id=$1`, [r]), /already started/)
  await q(admin, `delete from tasks where id=$1`, [tid])
  assert.equal((await get()).task_id, null)
  await assert.rejects(q(leo, `insert into requests(kind,project_id,title) values('change',$1,'x')`, [project]), /check constraint/)
})
test('reports link tasks without double counting', async () => {
  const before = (await one(null, 'select * from public_projects()')).total_tasks
  const call = (uid, done) => q(uid, `select submit_report($1,'week','did','todo','{}',$2,$3) id`, [project, done, [task2]])
  await call(mia, [task2]); await call(mia, [task2])
  const p = await one(null, 'select * from public_projects()')
  assert.equal(p.total_tasks, before); assert.equal(Number(p.completed_tasks), 1)
  await assert.rejects(call(leo, [task]), /row-level security/)
  const r = (await one(mia, 'select id from reports limit 1')).id
  assert.equal(await affected(mia, `update reports set review_status='approved' where id=$1`, [r]), 0)
  assert.equal(await affected(admin, `update reports set review_status='approved' where id=$1`, [r]), 1)
})
test('storage is limited to own folder; screenshots hidden from pending users', async () => {
  await q(mia, `insert into storage.objects(bucket_id,name) values('screenshots',$1)`, [`${mia}/a.png`])
  await assert.rejects(q(mia, `insert into storage.objects(bucket_id,name) values('screenshots',$1)`, [`${leo}/a.png`]), /row-level security/)
  const pend = await signup('Pend')
  assert.equal((await q(pend, 'select * from storage.objects')).length, 0)
  assert.equal((await q(leo, 'select * from storage.objects')).length, 1)
})
test('suspended members lose access; removal releases tasks; deletes cascade', async () => {
  await q(admin, `update profiles set status='suspended' where id=$1`, [leo])
  assert.equal((await q(leo, 'select * from projects')).length, 0)
  await q(admin, `delete from project_members where user_id=$1`, [mia])
  assert.equal((await db.query('select assignee_id from tasks where id=$1', [task])).rows[0].assignee_id, null)
  await q(admin, `delete from projects where id=$1`, [project])
  assert.equal((await q(admin, 'select * from tasks')).length, 0)
})

test('team roles: chosen at signup, changed only by admins, never grant access', async () => {
  const ana = await signup('Ana', { team_role: 'animator' }), bo = await signup('Bo', { team_role: 'admin' })
  const roleOf = async (id) => (await db.query('select team_role, role, status from profiles where id=$1', [id])).rows[0]
  assert.deepEqual(await roleOf(ana), { team_role: 'animator', role: 'member', status: 'pending' })
  assert.equal((await roleOf(bo)).team_role, null)
  await q(admin, `update profiles set status='approved' where id=$1`, [ana])
  await assert.rejects(q(ana, `update profiles set team_role='main_developer' where id=$1`, [ana]), /Only an admin can change team roles/)
  assert.equal(await affected(ana, `update profiles set team_role='animator', full_name='Ana B' where id=$1`, [ana]), 1)
  assert.equal(await affected(admin, `update profiles set team_role='main_developer' where id=$1`, [ana]), 1)
  assert.deepEqual(await roleOf(ana), { team_role: 'main_developer', role: 'member', status: 'approved' })
  await assert.rejects(q(ana, `insert into projects(name,code_name) values('Y','Y')`), /row-level security/)
  await assert.rejects(q(admin, `update profiles set team_role='boss' where id=$1`, [ana]), /profiles_team_role_check/)
  assert.equal(await affected(admin, `update profiles set team_role=null where id=$1`, [ana]), 1)
})

test('updates publish at once, keep their submission time when edited, and stay moderated', async () => {
  const feed = async () => q(admin, 'select * from public_feed')
  const row = async (id) => (await db.query('select * from work_updates where id=$1', [id])).rows[0]
  const pid = (await one(admin, `insert into projects(name,code_name) values('Instant','IN') returning id`)).id
  const tid = (await one(admin, `insert into tasks(project_id,title,assignee_id) values($1,'Rig',$2) returning id`, [pid, mia])).id
  const before = (await feed()).length
  const post = async (share) => (await one(mia, `insert into work_updates(project_id,task_id,body,status,public_requested,is_public,created_at) values($1,$2,'first','in_progress',$3,true,'2001-01-01') returning id`, [pid, tid, share])).id
  const priv = await post(false)
  // every new update is shared, even if an old app version asks for it not to be; the author can still unshare it
  assert.equal((await row(priv)).is_public, true); assert.equal((await feed()).length, before + 1)
  await q(mia, `update work_updates set public_requested=false where id=$1`, [priv])
  assert.equal((await row(priv)).is_public, false); assert.equal((await feed()).length, before)
  await new Promise((r) => setTimeout(r, 5))
  const pub = await post(true), at = (await row(pub)).created_at
  assert.ok(Date.now() - at < 60_000, 'server sets the time')
  const f = (await feed()).find((x) => x.id === pub)
  assert.deepEqual(Object.keys(f).sort(), ['avatar_path', 'body', 'created_at', 'id', 'member_name', 'project_name', 'status'])
  assert.equal(f.project_name, 'Private project'); assert.equal(+f.created_at, +at)
  // review, then edit by the author
  await q(admin, `update work_updates set review_status='changes_requested', review_note='fix' where id=$1`, [pub])
  assert.ok((await feed()).some((x) => x.id === pub))
  assert.equal(await affected(mia, `update work_updates set body='second', status='completed' where id=$1`, [pub]), 1)
  const e = await row(pub)
  assert.equal(+e.created_at, +at); assert.ok(e.edited_at >= at); assert.equal(e.review_status, 'pending')
  assert.equal((await feed()).find((x) => x.id === pub).body, 'second')
  const act = (await db.query('select * from activity where update_id=$1', [pub])).rows
  assert.equal(act.length, 1); assert.equal(act[0].summary, 'second'); assert.equal(+act[0].created_at, +at)
  assert.equal(await taskStatus(tid), 'completed')
  assert.ok((await q(admin, `select * from notifications where body like '%revised%'`)).length)
  await q(mia, `update work_updates set status='blocked' where id=$1`, [priv])
  assert.equal(await taskStatus(tid), 'completed', 'an older update cannot move the task')
  // who may do what
  await assert.rejects(q(mia, `update work_updates set created_at=now() where id=$1`, [pub]), /fixed/)
  await assert.rejects(q(mia, `update work_updates set is_public=true where id=$1`, [priv]), /Only an admin/)
  await assert.rejects(q(mia, `update work_updates set review_status='approved' where id=$1`, [pub]), /Only an admin/)
  await assert.rejects(q(admin, `update work_updates set body='x' where id=$1`, [pub]), /Only the author/)
  const cat = await signup('Cat'); await q(admin, `update profiles set status='approved' where id=$1`, [cat])
  assert.equal(await affected(cat, `update work_updates set body='x' where id=$1`, [pub]), 0)
  // an admin takedown sticks; the author can still unshare and share otherwise
  await q(admin, `update work_updates set is_public=false where id=$1`, [pub])
  await q(mia, `update work_updates set public_requested=false where id=$1`, [pub])
  await q(mia, `update work_updates set public_requested=true, body='third' where id=$1`, [pub])
  assert.ok(!(await feed()).some((x) => x.id === pub))
  await assert.rejects(q(mia, `update work_updates set public_hidden=false where id=$1`, [pub]), /Only an admin/)
  await q(admin, `update work_updates set is_public=true where id=$1`, [pub])
  assert.ok((await feed()).some((x) => x.id === pub))
  await q(mia, `update work_updates set public_requested=true where id=$1`, [priv]); assert.ok((await feed()).some((x) => x.id === priv))
  await q(mia, `update work_updates set public_requested=false where id=$1`, [priv]); assert.ok(!(await feed()).some((x) => x.id === priv))
  await q(admin, `delete from work_updates where id=$1`, [pub])
  assert.ok(!(await feed()).some((x) => x.id === pub)); assert.equal((await db.query('select 1 from activity where update_id=$1', [pub])).rows.length, 0)
})

test('timelines: the server records every status change, the first start and completion', async () => {
  const events = async (col, id) => (await db.query(`select from_status, status, user_id, created_at from status_events where ${col}=$1 order by id`, [id])).rows
  const get = async (t, id) => (await db.query(`select * from ${t} where id=$1`, [id])).rows[0]
  const pid = (await one(admin, `insert into projects(name,code_name,starts_at,due_date,completed_at) values('Time','TM','2026-12-01T09:00:00+05:30','2027-02-01','2001-01-01') returning id`)).id
  assert.equal((await get('projects', pid)).completed_at, null)
  const tid = (await one(admin, `insert into tasks(project_id,title,assignee_id,started_at) values($1,'Door',$2,'2001-01-01') returning id`, [pid, mia])).id
  assert.equal((await get('tasks', tid)).started_at, null, 'a pending task has not started')
  const set = (s) => q(mia, `update tasks set status=$2 where id=$1`, [tid, s])
  await set('in_progress')
  const start = (await get('tasks', tid)).started_at
  assert.ok(Math.abs(Date.now() - start) < 60_000)
  await set('on_hold'); await set('in_progress'); await set('in_progress')
  await q(mia, `update tasks set started_at='2001-01-01', completed_at='2001-01-01' where id=$1`, [tid])
  // updates and reports on the task move it, and land in the same timeline
  const post = (status) => one(mia, `insert into work_updates(project_id,task_id,body,status) values($1,$2,'w',$3) returning id`, [pid, tid, status])
  await post('in_progress'); await post('on_hold')
  await q(mia, `select submit_report($1,'week','','','{}',$2,'{}')`, [pid, [tid]])
  const t = await get('tasks', tid), ev = await events('task_id', tid)
  assert.equal(+t.started_at, +start, 'the first start is kept')
  assert.deepEqual(ev.map((e) => [e.from_status, e.status]), [[null, 'todo'], ['todo', 'in_progress'], ['in_progress', 'on_hold'], ['on_hold', 'in_progress'], ['in_progress', 'on_hold'], ['on_hold', 'completed']])
  assert.equal(+ev.at(-1).created_at, +t.completed_at); assert.equal(ev.at(-1).user_id, mia)
  await q(mia, `update tasks set completed_at='2001-01-01' where id=$1`, [tid])
  assert.equal(+(await get('tasks', tid)).completed_at, +t.completed_at)
  await set('in_progress'); assert.equal((await get('tasks', tid)).completed_at, null); assert.equal(+(await get('tasks', tid)).started_at, +start)
  assert.ok((await db.query(`select 1 from activity where task_id=$1`, [tid])).rows.length)
  const direct = (await one(admin, `insert into tasks(project_id,title,status) values($1,'Skip','completed') returning *`, [pid]))
  assert.equal(direct.started_at, null); assert.ok(direct.completed_at)
  // a request that starts a task starts its timeline in the right order
  const r = (await one(admin, `insert into requests(kind,project_id,title,assignee_id) values('work',$1,'Req',$2) returning id`, [pid, mia])).id
  await q(mia, `update requests set status='accepted' where id=$1`, [r]); await q(mia, `update requests set status='in_progress' where id=$1`, [r])
  const rt = (await get('requests', r)).task_id
  assert.deepEqual((await events('task_id', rt)).map((e) => e.status), ['todo', 'in_progress']); assert.ok((await get('tasks', rt)).started_at)
  await q(mia, `update tasks set status='on_hold' where id=$1`, [rt])
  assert.equal(await taskStatus(rt), 'on_hold'); assert.equal((await get('requests', r)).status, 'in_progress')
  // an update without a task has its own timeline
  const u = (await one(mia, `insert into work_updates(project_id,body,status) values($1,'solo','in_progress') returning id`, [pid])).id
  await q(mia, `update work_updates set body='solo 2' where id=$1`, [u]); await q(mia, `update work_updates set status='completed' where id=$1`, [u])
  assert.deepEqual((await events('update_id', u)).map((e) => [e.from_status, e.status]), [[null, 'in_progress'], ['in_progress', 'completed']])
  // projects
  await assert.rejects(q(mia, `update projects set starts_at=now() where id=$1 returning id`, [pid]).then((x) => { if (!x.length) throw new Error('blocked') }), /blocked/)
  await q(admin, `update projects set status='on_hold' where id=$1`, [pid]); await q(admin, `update projects set status='completed', completed_at='2001-01-01' where id=$1`, [pid])
  const p = await get('projects', pid)
  assert.ok(Math.abs(Date.now() - p.completed_at) < 60_000); assert.equal(+p.starts_at, +new Date('2026-12-01T03:30:00Z'))
  await q(admin, `update projects set name='Time 2', completed_at=now() where id=$1`, [pid]); assert.equal(+(await get('projects', pid)).completed_at, +p.completed_at)
  await assert.rejects(q(admin, `update projects set starts_at=now() + interval '1 day' where id=$1`, [pid]), /after the completion time/)
  assert.deepEqual((await db.query(`select status from status_events where project_id=$1 and task_id is null and update_id is null order by id`, [pid])).rows.map((e) => e.status), ['active', 'on_hold', 'completed'])
  // nobody can write or alter history
  for (const id of [mia, admin]) {
    await assert.rejects(q(id, `insert into status_events(project_id,status) values($1,'completed')`, [pid]), /permission denied/)
    await assert.rejects(q(id, `update status_events set created_at='2001-01-01'`), /permission denied/)
    await assert.rejects(q(id, `delete from status_events`), /permission denied/)
  }
  assert.ok((await q(mia, 'select * from status_events')).length); assert.equal((await q(leo, 'select * from status_events')).length, 0)
  await q(admin, `delete from projects where id=$1`, [pid]); assert.equal((await db.query('select 1 from status_events where project_id=$1', [pid])).rows.length, 0)
})

test('the timeline migration carries over recorded history only', async () => {
  const { db: old } = await createDb('0003')
  const uid = (await old.query(`insert into auth.users(email) values('o@x.test') returning id`)).rows[0].id
  const pid = (await old.query(`insert into projects(name,code_name) values('Old','OLD') returning id`)).rows[0].id
  await old.query(`update projects set status='completed' where id=$1`, [pid])
  const t = async (title, s) => (await old.query(`insert into tasks(project_id,title,status) values($1,$2,$3) returning id`, [pid, title, s])).rows[0].id
  const t1 = await t('a', 'in_progress'), t2 = await t('b', 'in_progress')
  const u = (await old.query(`insert into work_updates(project_id,user_id,task_id,body,status) values($1,$2,$3,'x','in_progress') returning *`, [pid, uid, t1])).rows[0]
  const before = (await old.query('select id, completed_at, created_at, status from projects')).rows
  await migrate(old, '0004')
  assert.deepEqual((await old.query('select id, completed_at, created_at, status from projects')).rows, before)
  const ev = (await old.query('select from_status, status, update_id, created_at from status_events order by id')).rows
  assert.deepEqual(ev.map((e) => [e.from_status, e.status]), [[null, 'active'], ['active', 'completed'], [null, 'in_progress']])
  assert.equal(+ev[1].created_at, +before[0].completed_at)
  const started = async (id) => (await old.query('select started_at from tasks where id=$1', [id])).rows[0].started_at
  assert.equal(+(await started(t1)), +u.created_at); assert.equal(await started(t2), null)
  await old.query(`update tasks set status='review' where id=$1`, [t2]); assert.equal(await started(t2), null, 'an unknown start is not invented')
})

test('admin access: granted by admins or in the database, enforced at once, never lost completely', async () => {
  const { db: d, as: run } = await createDb()
  const ask = (uid, sql, p) => run(uid, async (tx) => tx.query(sql, p))
  const join = async (n) => (await d.query(`insert into auth.users(email, raw_user_meta_data) values($1,$2) returning id`, [`${n}@x.test`, { full_name: n, team_role: 'animator', role: 'admin' }])).rows[0].id
  const who = async (id) => (await d.query('select role, status, team_role from profiles where id=$1', [id])).rows[0]
  const role = (by, id, r) => ask(by, 'update profiles set role=$2 where id=$1', [id, r])
  const make = (by) => ask(by, `insert into projects(name,code_name) values('P','P')`)
  const a = await join('a'), b = await join('b'), c = await join('c')
  // straight in the database: one cell is enough, and it also approves someone still waiting
  await d.query(`update profiles set role='admin' where id=$1`, [a])
  assert.deepEqual(await who(a), { role: 'admin', status: 'approved', team_role: 'animator' })
  await ask(a, `update profiles set status='approved' where id=$1`, [b])
  // members cannot raise themselves or anyone else, by any write
  await assert.rejects(role(b, b, 'admin'), /Only an admin/)
  assert.equal((await role(b, c, 'admin')).affectedRows, 0)
  await assert.rejects(ask(b, `insert into profiles(id,full_name,role,status) values($1,'x','admin','approved')`, [c]), /permission denied/)
  await assert.rejects(ask(b, 'delete from profiles where id=$1', [a]), /permission denied/)
  await assert.rejects(make(b), /row-level security/)
  // promotion and demotion apply to the very next request, and leave the team role alone
  await role(a, b, 'admin'); await make(b)
  await role(a, b, 'member'); await assert.rejects(make(b), /row-level security/)
  assert.deepEqual(await who(b), { role: 'member', status: 'approved', team_role: 'animator' })
  await ask(a, `update profiles set team_role='main_developer' where id=$1`, [b]); assert.equal((await who(b)).role, 'member')
  // a suspended admin has no power, and granting the role does not lift a suspension
  await ask(a, `update profiles set status='suspended' where id=$1`, [b]); await role(a, b, 'admin')
  assert.equal((await who(b)).status, 'suspended'); await assert.rejects(make(b), /row-level security/)
  // the last active admin survives demotion, suspension and deletion, even by a database administrator
  for (const sql of [`update profiles set role='member' where id=$1`, `update profiles set status='suspended' where id=$1`, 'delete from profiles where id=$1', 'delete from auth.users where id=$1'])
    await assert.rejects(d.query(sql, [a]), /at least one admin/, sql)
  await assert.rejects(role(a, a, 'member'), /at least one admin/)
  await d.query(`update profiles set status='approved' where id=$1`, [b])
  await assert.rejects(d.query(`delete from profiles where role='admin'`), /at least one admin/)
  await d.query('delete from auth.users where id=$1', [a]); assert.equal(await who(a), undefined)
  await d.query('delete from auth.users where id=$1', [c])
})

test('Home Page feed: approved members only, latest shared update per member, six newest', async () => {
  const { db: d, as: run } = await createDb()
  const ask = (uid, sql, p) => run(uid, async (tx) => (await tx.query(sql, p)).rows)
  const ids = []
  for (let i = 0; i < 9; i++) ids.push((await d.query(`insert into auth.users(email, raw_user_meta_data) values($1,$2) returning id`, [`u${i}@x.test`, { full_name: 'Same Name' }])).rows[0].id)
  const [boss, ...team] = ids, waiting = team.pop()
  await d.query(`update profiles set role='admin' where id=$1`, [boss])
  await d.query(`update profiles set status='approved' where id=any($1)`, [team])
  const pid = (await ask(boss, `insert into projects(name,code_name) values('P','P') returning id`))[0].id
  for (const t of team) await ask(boss, 'insert into project_members(project_id,user_id) values($1,$2)', [pid, t])
  const post = async (u, body) => { await new Promise((r) => setTimeout(r, 3)); return (await ask(u, `insert into work_updates(project_id,body,status) values($1,$2,'in_progress') returning id`, [pid, body]))[0].id }
  const feed = (u) => ask(u, 'select * from home_feed()')
  const bodies = async () => (await feed(team[0])).map((r) => r.body)
  for (const [i, t] of team.entries()) await post(t, `a${i}`)
  assert.deepEqual(await bodies(), ['a6', 'a5', 'a4', 'a3', 'a2', 'a1'])
  // a new update replaces the member's card and moves it to the front; history keeps both
  const b3 = await post(team[3], 'b3')
  assert.deepEqual(await bodies(), ['b3', 'a6', 'a5', 'a4', 'a2', 'a1'])
  assert.equal(new Set((await feed(boss)).map((r) => r.user_id)).size, 6)
  assert.equal((await ask(team[0], 'select * from activity where user_id=$1', [team[3]])).length, 2)
  // an update its author took down does not appear; removing the latest brings the earlier one back
  await ask(team[6], 'update work_updates set public_requested=false where id=$1', [await post(team[6], 'secret')]); assert.equal((await bodies())[1], 'a6')
  await ask(boss, 'update work_updates set is_public=false where id=$1', [b3])
  assert.deepEqual(await bodies(), ['a6', 'a5', 'a4', 'a3', 'a2', 'a1'])
  await ask(boss, `update profiles set status='suspended' where id=$1`, [team[6]])
  assert.deepEqual(await bodies(), ['a5', 'a4', 'a3', 'a2', 'a1', 'a0'])
  // nobody else gets anything
  for (const sql of ['select * from public_feed', 'select * from home_feed()', 'select * from work_updates']) {
    await assert.rejects(ask(null, sql), /permission denied/, sql)
    for (const u of [waiting, team[6]]) assert.equal((await ask(u, sql)).length, 0, sql)
  }
  await assert.rejects(ask(boss, 'delete from public_feed'), /permission denied/)
})

test('projects: admins archive, restore and delete; archiving keeps every record, deleting leaves none', async () => {
  const { db: d, as: run } = await createDb()
  const ask = (uid, sql, p) => run(uid, async (tx) => tx.query(sql, p))
  const ids = []
  for (const n of ['Boss', 'Mia']) ids.push((await d.query(`insert into auth.users(email, raw_user_meta_data) values($1,$2) returning id`, [`${n}@x.test`, { full_name: n }])).rows[0].id)
  const [boss, mia] = ids
  await d.query(`update profiles set role='admin' where id=$1`, [boss]); await d.query(`update profiles set status='approved' where id=$1`, [mia])
  const fill = async (name) => {
    const id = (await ask(boss, `insert into projects(name,code_name,is_public) values($1,'X',true) returning id`, [name])).rows[0].id
    const t = (await ask(boss, `insert into tasks(project_id,title,assignee_id) values($1,'Rig',$2) returning id`, [id, mia])).rows[0].id
    await ask(boss, `insert into tasks(project_id,title,assignee_id) values($1,'Unfinished',$2)`, [id, mia])
    await ask(mia, `insert into work_updates(project_id,task_id,body,status,public_requested) values($1,$2,'u','completed',true)`, [id, t])
    await ask(boss, `insert into story_entries(project_id,chapter_title,version,content,status) values($1,'C','1','text','published')`, [id])
    const r = (await ask(boss, `insert into requests(kind,project_id,title,description,assignee_id,related_task_id) values('work',$1,'R','d',$2,$3) returning id`, [id, mia, t])).rows[0].id
    await ask(mia, `insert into request_responses(request_id,body) values($1,'ok')`, [r])
    await ask(mia, `select submit_report($1,'d','c','p','{}',$2,'{}')`, [id, [t]])
    await d.query(`select public.notify_user($1,'added',$2)`, [mia, `/app/projects/${id}`])
    return id
  }
  const TABLES = ['project_members', 'tasks', 'work_updates', 'public_feed', 'story_entries', 'requests', 'request_responses', 'reports', 'report_tasks', 'status_events', 'notifications', 'activity']
  const count = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await d.query(`select count(*)::int n from ${t}`)).rows[0].n])))
  const get = async (id) => (await d.query('select * from projects where id=$1', [id])).rows[0]
  const archive = (by, id, on = true) => ask(by, `update projects set archived_at=${on ? `'2001-01-01'` : 'null'} where id=$1`, [id])

  const keep = await fill('Keep'), kept = await count()
  const gone = await fill('Gone')
  for (const t of TABLES) assert.ok((await count())[t] > kept[t], `${t} is covered`)
  await assert.rejects(archive(boss, gone), /Only completed projects/)
  await ask(boss, `update projects set status='completed' where id=$1`, [gone])
  // members can do none of it
  assert.equal((await archive(mia, gone)).affectedRows, 0)
  assert.equal((await ask(mia, 'delete from projects where id=$1', [gone])).affectedRows, 0)
  await assert.rejects(ask(null, 'delete from projects where id=$1', [gone]), /permission denied/)
  // archive keeps everything, adds one history line and leaves the public page
  const before = await count(), done = (await get(gone)).completed_at
  await archive(boss, gone)
  assert.ok(Date.now() - (await get(gone)).archived_at < 60_000); assert.equal(+(await get(gone)).completed_at, +done)
  assert.deepEqual(await count(), { ...before, activity: before.activity + 1 })
  assert.deepEqual((await ask(null, 'select name from public_projects()')).rows, [{ name: 'Keep' }])
  await archive(boss, gone, false); assert.equal((await get(gone)).archived_at, null)
  await archive(boss, gone); await ask(boss, `update projects set status='active' where id=$1`, [gone]); assert.equal((await get(gone)).archived_at, null)
  // delete removes this project only
  assert.equal((await ask(boss, 'delete from projects where id=$1', [gone])).affectedRows, 1)
  assert.equal(await get(gone), undefined); assert.ok(await get(keep))
  // Inbox messages such as "Task assigned" do not record their project, so only the ones that link to it go.
  const { notifications: _, ...left } = await count(), { notifications: __, ...want } = kept
  assert.deepEqual(left, want); assert.equal((await d.query('select 1 from notifications where link=$1', [`/app/projects/${gone}`])).rows.length, 0)
})

test('google sign-in: a first sign-in makes one pending member; existing profiles and rules stay as they were', async () => {
  const { db: d, as: run } = await createDb('0008')
  const ask = (uid, sql, p) => run(uid, async (tx) => tx.query(sql, p))
  const join = async (email, meta) => (await d.query('insert into auth.users(email, raw_user_meta_data) values($1,$2) returning id', [email, meta])).rows[0].id
  const get = async (id) => (await d.query('select * from profiles where id=$1', [id])).rows[0]
  const boss = await join('boss@x.test', { full_name: 'Boss' })
  await d.query(`update profiles set role='admin' where id=$1`, [boss])
  const before = await get(boss)
  await migrate(d, '0009')
  assert.deepEqual(await get(boss), before)

  const pic = 'https://lh3.googleusercontent.com/a/ACg8oc_x-1=s96-c', big = pic.replace('s96', 's256')
  const ana = await join('ana@x.test', { full_name: 'Ana Ray', name: 'Ana', avatar_url: pic, picture: pic, role: 'admin', status: 'approved' })
  const a = await get(ana)
  assert.deepEqual([a.full_name, a.avatar_path, a.role, a.status, a.team_role], ['Ana Ray', big, 'member', 'pending', null])
  assert.equal((await d.query(`select 1 from notifications where user_id=$1 and body='Ana Ray asked to join the workspace'`, [boss])).rows.length, 1)
  assert.equal((await ask(ana, 'select * from projects')).rows.length, 0)
  await assert.rejects(ask(ana, `update profiles set status='approved' where id=$1`, [ana]), /Only an admin/)

  // other names and pictures
  const b = await get(await join('ben@x.test', { name: 'Ben', picture: pic })); assert.deepEqual([b.full_name, b.avatar_path], ['Ben', big])
  const c = await get(await join('cy@x.test', null)); assert.deepEqual([c.full_name, c.avatar_path], ['cy', null])
  for (const bad of ['http://lh3.googleusercontent.com/a', 'https://evil.test/a.png', 'https://lh3.googleusercontent.com.evil.test/a', 'https://lh3.googleusercontent.com@evil.test/a', 'javascript:alert(1)', `${boss}/a.jpg`])
    assert.equal((await get(await join(`${Math.random()}@x.test`, { name: 'Z', avatar_url: bad }))).avatar_path, null, bad)

  // a later Google sign-in updates the account, not the profile
  await d.query(`update profiles set status='approved', team_role='animator' where id=$1`, [ana])
  await ask(ana, `update profiles set full_name='Ana R', avatar_path=$2 where id=$1`, [ana, `${ana}/me.jpg`])
  const kept = await get(ana), n = (await d.query('select count(*)::int n from profiles')).rows[0].n
  await d.query(`update auth.users set raw_user_meta_data=$2 where id=$1`, [ana, { full_name: 'Other', avatar_url: pic }])
  assert.deepEqual(await get(ana), kept); assert.equal((await d.query('select count(*)::int n from profiles')).rows[0].n, n)
  await assert.rejects(ask(ana, 'update profiles set avatar_path=$2 where id=$1', [ana, pic]), /Invalid avatar path/)
})
