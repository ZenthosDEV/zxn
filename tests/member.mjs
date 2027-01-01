// TEST ONLY: acts as a second signed-in member against the local test server.
import { createClient } from '@supabase/supabase-js'
const [, , cmd, arg] = process.argv
const s = createClient('http://127.0.0.1:54399', 'local-test', { auth: { persistSession: false, autoRefreshToken: false } })
const cred = { email: 'mia@zxn.test', password: 'mia-test-pass' }
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data }
if (cmd === 'signup') must(await s.auth.signUp({ ...cred, options: { data: { full_name: 'Mia Torres', title: 'Environment Artist' } } }))
else {
  const me = must(await s.auth.signInWithPassword(cred)).user.id
  if (cmd === 'update') {
    const t = must(await s.from('tasks').select('*').eq('assignee_id', me).eq('title', arg))[0]
    must(await s.from('work_updates').insert({ body: `${arg}: finished and ready for the team to look at.`, project_id: t.project_id, task_id: t.id, status: 'completed', public_requested: true }))
  }
  if (cmd === 'status') console.log(JSON.stringify({ profile: must(await s.from('profiles').select('full_name,role,status').eq('id', me)), projects: must(await s.from('projects').select('name')), tasks: must(await s.from('tasks').select('title,status').eq('assignee_id', me)), notes: must(await s.from('notifications').select('body')) }, null, 1))
  if (cmd === 'beat') must(await s.rpc('heartbeat'))
}
console.log('ok'); await s.removeAllChannels()
