// Runs the real migrations in an embedded Postgres, with stand-ins for the parts Supabase provides.
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'

const PRELUDE = `
create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage;
create table auth.users(id uuid primary key default gen_random_uuid(), email text unique, password text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, unique(bucket_id, name));
alter table storage.objects enable row level security;
grant usage on schema auth, storage to anon, authenticated;
grant all on storage.objects to authenticated; grant execute on function auth.uid() to anon, authenticated;
create publication supabase_realtime;`

const dir = new URL('../supabase/migrations/', import.meta.url)
const files = readdirSync(dir).sort()
/** Runs the migrations whose number matches, e.g. '0004'. */
export async function migrate(db, number) {
  for (const f of files.filter((x) => x.startsWith(number))) await db.exec(readFileSync(new URL(f, dir), 'utf8'))
}

/** A database with every migration, or only those up to the given number. */
export async function createDb(last = '9999') {
  const db = new PGlite()
  await db.exec(PRELUDE)
  for (const f of files) if (f.slice(0, 4) <= last) await migrate(db, f)
  const as = (uid, fn) => db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.sub', $1, true)`, [uid ?? ''])
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
    return fn(tx)
  })
  return { db, as }
}
