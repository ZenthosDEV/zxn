import type { Project, StatusEvent, Task } from './types'

const LABELS: Record<string, string> = { todo: 'To do', open: 'Open', bug_fix: 'Bug fix' }
export const label = (s: string) => LABELS[s] ?? (s[0].toUpperCase() + s.slice(1)).replaceAll('_', ' ')

export const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
export const taskKey = (t: Task, p?: Project) =>
  `#${(p?.code_name ?? 'TASK').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 4).toUpperCase() || 'TASK'}-${t.num}`

/** Date-only columns are local calendar days, so they must not be parsed as UTC. */
const parse = (s: string) => new Date(s.length === 10 ? `${s}T00:00:00` : s)
const ZONE = 'Asia/Colombo'
/** Calendar days show as stored; real timestamps show the day it was in Sri Lanka. */
export const fmtDate = (s: string) => parse(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: s.length === 10 ? undefined : ZONE })
const stamp = new Intl.DateTimeFormat('en-US', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: ZONE })
/** Sri Lanka time for every viewer, e.g. "01 Jan 2027 · 01:12 PM". */
export function fmtDateTime(s: string) {
  const p = Object.fromEntries(stamp.formatToParts(new Date(s)).map((x) => [x.type, x.value]))
  return `${p.day} ${p.month} ${p.year} · ${p.hour}:${p.minute} ${p.dayPeriod}`
}
/** Values for <input type="datetime-local">, read and written as Sri Lanka time (always UTC+5:30). */
export const toLocalInput = (d: Date) => new Date(+d + 330 * 60_000).toISOString().slice(0, 16)
export const fromLocalInput = (v: string) => new Date(`${v}:00+05:30`).toISOString()

/** Milliseconds from start to end, or to now while unfinished. Null when it has not begun. */
export function span(start: string | null, end: string | null, now: number) {
  const ms = start ? (end ? +new Date(end) : now) - +new Date(start) : -1
  // Clocks differ a little between the browser and the server.
  return ms < 0 ? (ms > -60_000 && start ? 0 : null) : ms
}
/** Time spent On Hold between start and end. Events are in order. */
export function heldTime(events: StatusEvent[], start: string, end: string | null, now: number) {
  const from = +new Date(start), to = end ? +new Date(end) : now
  return events.reduce((sum, e, i) => {
    if (e.status !== 'on_hold') return sum
    const next = events[i + 1]
    return sum + Math.max(0, Math.min(to, next ? +new Date(next.created_at) : to) - Math.max(from, +new Date(e.created_at)))
  }, 0)
}
/** e.g. "2d 4h 10m", or "4m 05s" under an hour. */
export function fmtDuration(ms: number) {
  const s = Math.floor(ms / 1000), m = Math.floor(s / 60)
  if (m < 60) return m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`
  return [[Math.floor(m / 1440), 'd'], [Math.floor(m / 60) % 24, 'h'], [m % 60, 'm']].filter(([n]) => n).map(([n, u]) => `${n}${u}`).join(' ')
}
export function ago(s: string) {
  const m = Math.floor((Date.now() - +new Date(s)) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  if (m < 1440) return `${Math.floor(m / 60)}h ago`
  return m < 10080 ? `${Math.floor(m / 1440)}d ago` : fmtDate(s)
}
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const isOverdue = (t: { due_date: string | null; status: string }) => !!t.due_date && t.status !== 'completed' && t.due_date < dayKey(new Date())

/** Single source of truth for progress: completed tasks / all tasks. */
export function progress(tasks: Task[]) {
  const done = tasks.filter((t) => t.status === 'completed').length
  return { done, total: tasks.length, pct: tasks.length ? Math.round((done / tasks.length) * 100) : 0 }
}
export const byNewest = (a: { created_at: string }, b: { created_at: string }) => b.created_at.localeCompare(a.created_at)
