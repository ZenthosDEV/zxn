// TEST ONLY. A small in-memory stand-in for the Supabase HTTP and realtime APIs, backed by the real
// migration (including RLS) in an embedded Postgres. Data disappears when it stops. Never deploy this.
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { createDb } from './db.mjs'

const PORT = 54399
const { db, as } = await createDb()
let googleOn = true
const files = new Map(), sockets = new Set()
const id = (s) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw Object.assign(new Error('bad identifier'), { code: 400 }); return `"${s}"` }
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const tokenFor = (uid) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: uid, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.test`
const uidOf = (t) => { try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url')).sub ?? null } catch { return null } }

// Same default signup policy the README recommends for a first run: email confirmation off.
const userOf = (u) => ({ id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: u.raw_user_meta_data, created_at: new Date().toISOString() })
const sessionOf = (u) => ({ access_token: tokenFor(u.id), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: u.id, user: userOf(u) })

await db.exec(`create function notify_change() returns trigger language plpgsql security definer as $$
begin perform pg_notify('chg', json_build_object('table', tg_table_name, 'type', tg_op, 'row', case when tg_op='DELETE' then json_build_object('id', to_jsonb(old)->>'id') else to_json(new) end)::text); return null; end $$;
do $$ declare t text; begin for t in select tablename from pg_publication_tables where pubname='supabase_realtime' loop
execute format('create trigger zz_notify after insert or update or delete on public.%I for each row execute function notify_change()', t); end loop; end $$;`)
await db.listen('chg', (raw) => { const c = JSON.parse(raw); setTimeout(() => void broadcast(c), 20) })
async function broadcast({ table, type, row }) {
  for (const s of sockets) for (const [topic, ch] of s.channels) {
    const ids = ch.subs.filter((x) => x.table === table && (x.event === '*' || x.event === type) && (!x.filter || x.filter === `id=eq.${row.id}`)).map((x) => x.id)
    if (!ids.length) continue
    if (type !== 'DELETE' && row.id) { // realtime only delivers rows the subscriber may read
      const ok = await as(ch.uid, async (tx) => (await tx.query(`select 1 from public.${id(table)} where id=$1`, [row.id])).rows.length).catch(() => 0)
      if (!ok) continue
    }
    s.push(topic, 'postgres_changes', { ids, data: { schema: 'public', table, type, commit_timestamp: new Date().toISOString(), columns: [], errors: null, record: type === 'DELETE' ? {} : row, old_record: row } })
  }
}

function where(params, vals) {
  const out = []
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue
    const [, op, x] = v.match(/^(eq|in)\.(.*)$/s) ?? (() => { throw Object.assign(new Error(`unsupported filter ${v}`), { code: 400 }) })()
    vals.push(op === 'in' ? x.slice(1, -1).split(',').map((s) => s.replace(/^"|"$/g, '')) : x)
    out.push(op === 'in' ? `${id(k)}::text = any($${vals.length})` : `${id(k)}::text = $${vals.length}`)
  }
  return out.length ? ` where ${out.join(' and ')}` : ''
}


async function rest(req, url, uid, body) {
  const name = url.pathname.slice('/rest/v1/'.length)
  const rows = await as(uid, async (tx) => {
    if (name.startsWith('rpc/')) {
      const args = Object.entries(body ?? {})
      const r = await tx.query(`select * from public.${id(name.slice(4))}(${args.map(([k], i) => `${id(k)} => $${i + 1}`).join(',')})`, args.map(([, v]) => v))
      return r.rows
    }
    const t = `public.${id(name)}`, vals = []
    const ret = (req.headers.prefer ?? '').includes('return=representation') ? ' returning *' : ''
    if (req.method === 'GET') {
      const w = where(url.searchParams, vals)
      const o = url.searchParams.get('order')?.split(',').map((s) => { const [c, d] = s.split('.'); return `${id(c)} ${d === 'desc' ? 'desc' : 'asc'}` }).join(',')
      return (await tx.query(`select * from ${t}${w}${o ? ` order by ${o}` : ''} limit ${Number(url.searchParams.get('limit') ?? 1000)} offset ${Number(url.searchParams.get('offset') ?? 0)}`, vals)).rows
    }
    if (req.method === 'POST') {
      const list = Array.isArray(body) ? body : [body], cols = Object.keys(list[0])
      const tuples = list.map((r) => `(${cols.map((c) => { vals.push(r[c]); return `$${vals.length}` }).join(',')})`)
      return (await tx.query(`insert into ${t}(${cols.map(id).join(',')}) values ${tuples.join(',')}${ret}`, vals)).rows
    }
    if (req.method === 'PATCH') {
      const set = Object.entries(body).map(([c, v]) => { vals.push(v); return `${id(c)}=$${vals.length}` }).join(',')
      return (await tx.query(`update ${t} set ${set}${where(url.searchParams, vals)}${ret}`, vals)).rows
    }
    return (await tx.query(`delete from ${t}${where(url.searchParams, vals)}${ret}`, vals)).rows
  })
  const day = new Set(['due_date', 'deadline'])
  const clean = JSON.parse(JSON.stringify(rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date && day.has(k) ? v.toISOString().slice(0, 10) : typeof v === 'bigint' ? Number(v) : v])))))
  if ((req.headers.accept ?? '').includes('vnd.pgrst.object')) {
    if (clean.length !== 1) throw Object.assign(new Error('not a single row'), { code: 406 })
    return clean[0]
  }
  return clean
}

async function auth(req, url, uid, body) {
  const p = url.pathname.slice('/auth/v1/'.length)
  const find = async (col, v) => (await db.query(`select * from auth.users where ${col}=$1`, [v])).rows[0]
  const fail = (m) => { throw Object.assign(new Error(m), { code: 400 }) }
  if (p === 'settings') return { external: { google: googleOn, email: true } }
  if (p === 'authorize') { // stands in for Google's account chooser; ?as= is what the person picked there
    const to = url.searchParams.get('redirect_to'), who = url.searchParams.get('as')
    if (!who) return { html: ['new', 'existing', 'cancel'].map((w) => `<p><a id="${w}" href="${url.pathname}?${new URLSearchParams({ as: w, redirect_to: to })}">${w}</a></p>`).join('') }
    if (who === 'cancel') return { location: `${to}?error=access_denied&error_description=The+user+denied+access#error=access_denied&error_description=The+user+denied+access` }
    const email = who === 'new' ? 'gina@gmail.test' : 'member@x.test'
    // Supabase signs into the existing account when the verified address matches.
    const u = (await find('email', email)) ?? (await db.query('insert into auth.users(email,raw_user_meta_data) values($1,$2) returning *', [email, { full_name: 'Gina Google', avatar_url: 'https://lh3.googleusercontent.com/a/test=s96-c' }])).rows[0]
    const s = sessionOf(u)
    return { location: `${to}#${new URLSearchParams({ access_token: s.access_token, refresh_token: s.refresh_token, expires_in: '3600', expires_at: String(s.expires_at), token_type: 'bearer' })}` }
  }
  if (p === 'signup') {
    if (await find('email', body.email)) fail('User already registered')
    return sessionOf((await db.query('insert into auth.users(email,password,raw_user_meta_data) values($1,$2,$3) returning *', [body.email, body.password, body.data ?? {}])).rows[0])
  }
  if (p === 'token') {
    const u = url.searchParams.get('grant_type') === 'password' ? await find('email', body.email) : await find('id', body.refresh_token)
    if (!u || (body.password !== undefined && u.password !== body.password)) fail('Invalid login credentials')
    return sessionOf(u)
  }
  if (p === 'user') {
    if (req.method === 'PUT' && body.password) await db.query('update auth.users set password=$1 where id=$2', [body.password, uid])
    return userOf((await find('id', uid)) ?? fail('No user'))
  }
  return {}
}

async function storage(req, res, url, uid, raw) {
  const parts = decodeURIComponent(url.pathname.slice('/storage/v1/object/'.length)).split('/')
  if (req.method === 'GET') { // public/<bucket>/… or sign/<bucket>/…
    const f = files.get(parts.slice(1).join('/'))
    if (parts[0] === 'public' && parts[1] !== 'avatars') throw Object.assign(new Error('private'), { code: 400 })
    if (!f) throw Object.assign(new Error('not found'), { code: 404 })
    res.writeHead(200, { 'content-type': f.type, 'access-control-allow-origin': '*' }); res.end(f.data); return undefined
  }
  if (parts[0] === 'sign') {
    const { paths } = JSON.parse(raw)
    const ok = new Set(await as(uid, async (tx) => (await tx.query('select name from storage.objects where bucket_id=$1', [parts[1]])).rows.map((r) => r.name)))
    return paths.map((path) => (ok.has(path) ? { path, signedURL: `/object/sign/${parts[1]}/${path}?token=t`, error: null } : { path, signedURL: null, error: 'not found' }))
  }
  if (req.method === 'DELETE') {
    const { prefixes } = JSON.parse(raw)
    const gone = await as(uid, async (tx) => (await tx.query('delete from storage.objects where bucket_id=$1 and name=any($2) returning name', [parts[0], prefixes])).rows)
    gone.forEach((g) => files.delete(`${parts[0]}/${g.name}`)); return gone
  }
  const [bucket, ...rest_] = parts, name = rest_.join('/')
  await as(uid, (tx) => tx.query('insert into storage.objects(bucket_id,name) values($1,$2)', [bucket, name]))
  let data = raw, type = req.headers['content-type'] ?? ''
  if (type.startsWith('multipart')) {
    const form = await new Response(raw, { headers: { 'content-type': type } }).formData()
    const f = [...form.values()].find((v) => typeof v !== 'string'); data = Buffer.from(await f.arrayBuffer()); type = f.type
  }
  files.set(`${bucket}/${name}`, { data, type }); return { Key: `${bucket}/${name}`, Id: randomUUID() }
}

const server = createServer(async (req, res) => {
  const head = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, apikey, content-type, prefer, x-client-info, x-upsert, accept-profile, content-profile, cache-control, x-supabase-api-version, x-retry-count', 'access-control-allow-methods': '*, GET, POST, PATCH, PUT, DELETE', 'content-type': 'application/json' }
  if (req.method === 'OPTIONS') { res.writeHead(204, head); return res.end() }
  const url = new URL(req.url, `http://localhost:${PORT}`), uid = uidOf((req.headers.authorization ?? '').replace('Bearer ', ''))
  const chunks = []; for await (const c of req) chunks.push(c)
  const raw = Buffer.concat(chunks)
  try {
    let out
    if (url.pathname === '/test/google') { googleOn = url.searchParams.get('on') === '1'; out = {} }
    else if (url.pathname === '/test/make-admin') { // stands in for the README's SQL Editor step
      await db.query(`update public.profiles set role='admin', status='approved' where id=(select id from auth.users where email=$1)`, [url.searchParams.get('email')]); out = {}
    } else if (url.pathname.startsWith('/storage/')) out = await storage(req, res, url, uid, raw)
    else { const body = raw.length ? JSON.parse(raw) : undefined; out = url.pathname.startsWith('/auth/') ? await auth(req, url, uid, body) : await rest(req, url, uid, body) }
    if (out?.location) { res.writeHead(302, { location: out.location }); res.end() }
    else if (out?.html) { res.writeHead(200, { 'content-type': 'text/html' }); res.end(out.html) }
    else if (out !== undefined) { res.writeHead(200, head); res.end(JSON.stringify(out)) }
  } catch (e) {
    console.log(req.method, req.url, '->', e.message)
    res.writeHead(typeof e.code === 'number' ? e.code : 400, head); res.end(JSON.stringify({ message: e.message, msg: e.message, code: String(e.code) }))
  }
})

new WebSocketServer({ server }).on('connection', (ws) => {
  let array = true
  ws.channels = new Map(); sockets.add(ws); ws.on('close', () => sockets.delete(ws))
  const send = (join, ref, topic, event, payload) => ws.send(JSON.stringify(array ? [join, ref, topic, event, payload] : { join_ref: join, ref, topic, event, payload }))
  ws.push = (topic, event, payload) => send(null, null, topic, event, payload)
  ws.on('message', (m) => {
    const x = JSON.parse(m.toString()); array = Array.isArray(x)
    const [join, ref, topic, event, payload] = array ? x : [x.join_ref, x.ref, x.topic, x.event, x.payload]
    let response = {}
    if (event === 'phx_join') {
      const subs = (payload.config?.postgres_changes ?? []).map((c, i) => ({ ...c, id: i + 1 }))
      ws.channels.set(topic, { subs, uid: uidOf(payload.access_token ?? '') }); response = { postgres_changes: subs }
    } else if (event === 'phx_leave') ws.channels.delete(topic)
    else if (event === 'access_token' && ws.channels.has(topic)) { ws.channels.get(topic).uid = uidOf(payload.access_token); return }
    send(join, ref, topic, 'phx_reply', { status: 'ok', response })
  })
})
server.listen(PORT, '127.0.0.1', () => console.log(`Test server on http://localhost:${PORT} (in-memory)`))
