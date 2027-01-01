// Read-only check of the configured Supabase project, as an anonymous visitor. Never prints the key.
import { existsSync } from 'node:fs'
if (!existsSync('.env.local')) { console.log('MISSING .env.local'); process.exit(1) }
process.loadEnvFile('.env.local')
const url = (process.env.VITE_SUPABASE_URL ?? '').replace(/\/$/, ''), key = process.env.VITE_SUPABASE_ANON_KEY ?? ''
let role = key.startsWith('sb_publishable_') ? 'publishable' : key.startsWith('sb_secret_') ? 'SECRET' : 'unknown'
try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role ?? role } catch {}
console.log('url looks valid:', /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url), '| key type:', role)
if (role === 'SECRET' || role === 'service_role') { console.log('STOP: this is a secret key. Use the publishable key.'); process.exit(1) }
const get = async (path, init = {}) => {
  try { const r = await fetch(url + path, { ...init, headers: { apikey: key, 'content-type': 'application/json' }, signal: AbortSignal.timeout(15000) }); return [r.status, await r.text()] }
  catch (e) { return ['ERR', e.cause?.code ?? e.message] }
}
const show = async (name, path, init) => { const [s, t] = await get(path, init); console.log(name.padEnd(26), s, t.slice(0, 130)) }
await show('home_feed (want 401)', '/rest/v1/rpc/home_feed', { method: 'POST', body: '{}' })
await show('public_projects (want 200)', '/rest/v1/rpc/public_projects', { method: 'POST', body: '{}' })
await Promise.all(['public_feed', 'profiles', 'projects', 'tasks', 'work_updates', 'reports', 'requests', 'story_entries', 'activity', 'notifications', 'status_events'].map((t) => show(`${t} (want 401)`, `/rest/v1/${t}?select=*&limit=1`)))
const [s, t] = await get('/auth/v1/settings')
try { const a = JSON.parse(t); console.log('auth', s, '| signup open:', !a.disable_signup, '| email on:', a.external?.email, '| confirmation required:', !a.mailer_autoconfirm) } catch { console.log('auth', s, t.slice(0, 130)) }
