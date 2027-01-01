import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDb } from './db.mjs'

const add = async (db, email, provider = 'google') => (await db.query(
  'insert into auth.users(email, raw_app_meta_data) values($1,$2) returning id',
  [email, { provider, providers: [provider] }])).rows[0].id
const who = async (db, id) => (await db.query('select role, status, team_role from profiles where id=$1', [id])).rows[0]

test('only the configured Google address starts as an approved admin', async () => {
  const { db, as } = await createDb()
  await db.query(`select set_default_admin(' Boss@Gmail.com ')`)
  const fake = await add(db, 'BOSS@gmail.com', 'email'), boss = await add(db, 'boss@gmail.com'), mia = await add(db, 'mia@gmail.com')
  assert.deepEqual(await who(db, fake), { role: 'member', status: 'pending', team_role: null })
  assert.deepEqual(await who(db, boss), { role: 'admin', status: 'approved', team_role: null })
  assert.deepEqual(await who(db, mia), { role: 'member', status: 'pending', team_role: null })

  await as(mia, (tx) => tx.query(`update profiles set full_name='Mia', team_role='animator' where id=$1`, [mia]))
  assert.equal((await who(db, mia)).team_role, 'animator')
  await assert.rejects(as(mia, (tx) => tx.query(`update profiles set team_role='game_developer' where id=$1`, [mia])), /Only an admin/)
  await assert.rejects(as(mia, (tx) => tx.query(`select set_default_admin('mia@gmail.com')`)), /permission denied/)
})

test('an existing Google account is promoted when it is configured', async () => {
  const { db } = await createDb()
  const id = await add(db, 'late@gmail.com')
  assert.equal((await db.query(`select set_default_admin('late@gmail.com') as r`)).rows[0].r, 'promoted')
  assert.deepEqual(await who(db, id), { role: 'admin', status: 'approved', team_role: null })
})
