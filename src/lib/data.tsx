import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import { useMe } from './auth'
import { useToast } from '../components/Toast'
import type { Profile, Project, Tables, Task } from './types'

export type TableName = keyof Tables
/** Sort order per table, plus a cap for the feeds that grow without bound. */
const TABLES: Record<TableName, { order: string[]; desc?: boolean; cap?: number }> = {
  profiles: { order: ['created_at', 'id'] }, presence: { order: ['user_id'] },
  projects: { order: ['created_at', 'id'], desc: true }, project_members: { order: ['project_id', 'user_id'] },
  tasks: { order: ['num'] }, work_updates: { order: ['created_at', 'id'], desc: true },
  story_entries: { order: ['created_at', 'id'] }, requests: { order: ['created_at', 'id'], desc: true },
  request_responses: { order: ['created_at', 'id'] }, reports: { order: ['submitted_at', 'id'], desc: true },
  report_tasks: { order: ['report_id', 'task_id'] }, activity: { order: ['created_at', 'id'], desc: true, cap: 2000 },
  notifications: { order: ['created_at', 'id'], desc: true, cap: 50 },
  status_events: { order: ['id'] },
}
const NAMES = Object.keys(TABLES) as TableName[]
const EMPTY = Object.fromEntries(NAMES.map((n) => [n, []])) as unknown as Tables
const PAGE = 1000

async function fetchAll(name: TableName) {
  const { order, desc, cap = Infinity } = TABLES[name]
  const rows: unknown[] = []
  for (;;) {
    const size = Math.min(PAGE, cap - rows.length)
    let q = supabase.from(name).select('*')
    for (const col of order) q = q.order(col, { ascending: !desc })
    const { data, error } = await q.range(rows.length, rows.length + size - 1)
    if (error) throw error
    rows.push(...data)
    if (data.length < size || rows.length >= cap) return rows
  }
}

type Result = PromiseLike<{ error: { message: string } | null }>
interface DataState {
  db: Tables; ready: boolean; live: boolean; loadError: string | null
  member: (id: string | null) => Profile | undefined
  project: (id: string | null) => Project | undefined
  task: (id: string | null) => Task | undefined
  projectTasks: (id: string) => Task[]
  projectTeam: (id: string) => Profile[]
  myProjects: Project[]
  team: Profile[]
  isOnline: (id: string) => boolean
  /** Runs a write, reports the outcome, refreshes the tables it touched. Returns true on success. */
  run: (write: () => Result, done: string | null, touched: TableName[]) => Promise<boolean>
  reloadAll: () => Promise<void>
}
const Ctx = createContext<DataState>(null!)
export const useData = () => useContext(Ctx)

export function DataProvider({ children }: { children: ReactNode }) {
  const me = useMe()
  const toast = useToast()
  const [db, setDb] = useState<Tables>(EMPTY)
  const [ready, setReady] = useState(false)
  const [live, setLive] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now())
  const seq = useRef<Partial<Record<TableName, number>>>({})
  const timers = useRef<Partial<Record<TableName, number>>>({})

  const refresh = useCallback(async (names: TableName[]) => {
    const parts = await Promise.all(names.map(async (n) => {
      const id = (seq.current[n] = (seq.current[n] ?? 0) + 1)
      const rows = await fetchAll(n)
      return seq.current[n] === id ? [n, rows] : null // a newer request wins
    }))
    const fresh = parts.filter((p) => p !== null)
    if (fresh.length) setDb((d) => ({ ...d, ...Object.fromEntries(fresh) }))
  }, [])

  const reloadAll = useCallback(async () => {
    try { await refresh(NAMES); setReady(true); setLoadError(null) }
    catch (e) { setLoadError((e as Error).message ?? 'Could not load the workspace') }
  }, [refresh])

  useEffect(() => {
    void reloadAll()
    let ch = supabase.channel(`workspace-${me.id}`)
    for (const table of NAMES) {
      ch = ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
        clearTimeout(timers.current[table])
        timers.current[table] = window.setTimeout(() => void refresh([table]).catch(() => {}), 150)
      })
    }
    ch.subscribe((status) => {
      setLive(status === 'SUBSCRIBED')
      if (status === 'SUBSCRIBED') void reloadAll() // also catches up after a reconnect
    })
    const beat = () => { void supabase.rpc('heartbeat').then(() => {}); setNow(Date.now()) }
    beat()
    const t = window.setInterval(beat, 45_000)
    return () => { clearInterval(t); Object.values(timers.current).forEach(clearTimeout); void supabase.removeChannel(ch) }
  }, [me.id, refresh, reloadAll])

  // Access decides which rows the database returns, so a promotion or demotion reloads them all.
  const role = useRef(me.role)
  useEffect(() => { if (role.current !== me.role) { role.current = me.role; void reloadAll() } }, [me.role, reloadAll])

  const run = useCallback<DataState['run']>(async (write, done, touched) => {
    try {
      const { error } = await write()
      if (error) { toast(error.message, 'error'); return false }
    } catch (e) { toast((e as Error).message, 'error'); return false }
    if (done) toast(done)
    // The database logs a status event for these, so their timelines refresh with them.
    await refresh(touched.some((t) => t === 'tasks' || t === 'projects' || t === 'work_updates') ? [...touched, 'status_events'] : touched).catch(() => {})
    return true
  }, [refresh, toast])

  const value = useMemo<DataState>(() => {
    const profiles = new Map(db.profiles.map((p) => [p.id, p]))
    const projects = new Map(db.projects.map((p) => [p.id, p]))
    const tasks = new Map(db.tasks.map((t) => [t.id, t]))
    const seen = new Map(db.presence.map((p) => [p.user_id, +new Date(p.last_seen)]))
    const team = db.profiles.filter((p) => p.status === 'approved')
    const mine = new Set(db.project_members.filter((m) => m.user_id === me.id).map((m) => m.project_id))
    return {
      db, ready, live, loadError, run, reloadAll, team,
      member: (id) => (id ? profiles.get(id) : undefined),
      project: (id) => (id ? projects.get(id) : undefined),
      task: (id) => (id ? tasks.get(id) : undefined),
      projectTasks: (id) => db.tasks.filter((t) => t.project_id === id),
      projectTeam: (id) => db.project_members.filter((m) => m.project_id === id).map((m) => profiles.get(m.user_id)).filter((p) => p !== undefined),
      myProjects: db.projects.filter((p) => mine.has(p.id)),
      isOnline: (id) => id === me.id || now - (seen.get(id) ?? 0) < 120_000,
    }
  }, [db, ready, live, loadError, run, reloadAll, me.id, now])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
