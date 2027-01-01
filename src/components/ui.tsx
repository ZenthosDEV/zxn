import { X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { avatarUrl } from '../lib/supabase'
import { initials, label } from '../lib/util'

/** The original ZXN logo. Every screen uses this one file. */
export const Logo = () => <img className="logo" src="/zxn-logo.png" width={443} height={403} alt="" />

export const Card = ({ title, action, children, className = '' }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`card ${className}`}>
    {(title || action) && <header className="card-head"><h2>{title}</h2>{action}</header>}
    {children}
  </section>
)

export const PageHead = ({ title, sub, children }: { title: string; sub: string; children?: ReactNode }) => (
  <div className="page-head"><div><h1>{title}</h1><p>{sub}</p></div>{children && <div className="row">{children}</div>}</div>
)

export function Avatar({ name, path, size = 36, online }: { name: string; path: string | null; size?: number; online?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null)
  const url = avatarUrl(path)
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.36 }} title={name}>
      {url && broken !== url ? <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(url)} /> : initials(name)}
      {online !== undefined && <i className={online ? 'dot on' : 'dot'} aria-label={online ? 'Online' : 'Offline'} />}
    </span>
  )
}

const TONE: Record<string, string> = {
  completed: 'good', approved: 'good', published: 'good', active: 'info', accepted: 'info', review: 'info', submitted: 'info',
  in_progress: 'warn', pending: 'warn', high: 'warn', on_hold: 'mute', blocked: 'bad', declined: 'bad', urgent: 'bad', suspended: 'bad', changes_requested: 'bad',
}
export const tone = (s: string) => TONE[s] ?? 'mute'
export const Pill = ({ s, text }: { s: string; text?: string }) => <span className={`pill ${tone(s)}`}>{text ?? label(s)}</span>

/** A status pill that is also a native select, for inline editing in tables. */
export const PillSelect = ({ value, options, onChange, name, text }: { value: string; options: readonly string[]; onChange: (v: string) => void; name: string; text?: Record<string, string> }) => (
  <select className={`pill pill-select ${tone(value)}`} value={value} aria-label={name} onChange={(e) => onChange(e.target.value)}>
    {options.map((o) => <option key={o} value={o}>{text?.[o] ?? label(o)}</option>)}
  </select>
)

export const Bar = ({ pct, name }: { pct: number; name: string }) => (
  <div className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={name}><i style={{ width: `${pct}%` }} /></div>
)

export function Ring({ pct, size = 78 }: { pct: number; size?: number }) {
  const r = 32, c = 2 * Math.PI * r
  return (
    <svg className="ring" width={size} height={size} viewBox="0 0 78 78" role="img" aria-label={`${pct}% complete`}>
      <circle cx="39" cy="39" r={r} /><circle cx="39" cy="39" r={r} className="val" strokeDasharray={`${(c * pct) / 100} ${c}`} transform="rotate(-90 39 39)" />
    </svg>
  )
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>
export const Spinner = () => <div className="spinner" role="status" aria-label="Loading" />

export const Field = ({ label: l, children, hint }: { label: string; children: ReactNode; hint?: string }) => (
  <label className="field"><span>{l}</span>{children}{hint && <small>{hint}</small>}</label>
)

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return createPortal(
    <dialog ref={ref} className={`modal ${wide ? 'wide' : ''}`} aria-label={title}
      onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose() } }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="modal-in">
        <header><h2>{title}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button></header>
        {children}
      </div>
    </dialog>, document.body)
}

/** Form shell: blocks double submits and closes only when the save worked. */
export function FormModal({ title, onClose, submit, onSubmit, children, wide, danger }: { title: string; onClose: () => void; submit: string; danger?: boolean; onSubmit: () => Promise<boolean>; children: ReactNode; wide?: boolean }) {
  const [busy, setBusy] = useState(false)
  const go = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true)
    const ok = await onSubmit()
    setBusy(false)
    if (ok) onClose()
  }
  return (
    <Modal title={title} onClose={onClose} wide={wide}>
      <form onSubmit={go} className="form">{children}
        <footer><button type="button" className="btn" onClick={onClose}>Cancel</button><button className={danger ? 'btn danger' : 'btn primary'} disabled={busy}>{busy ? (danger ? 'Deleting…' : 'Saving…') : submit}</button></footer>
      </form>
    </Modal>
  )
}

export function ConfirmButton({ children, question, action, onConfirm, className = 'btn small danger', name }: { children: ReactNode; question: string; action: string; onConfirm: () => Promise<unknown>; className?: string; name?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} aria-label={name} title={name} onClick={() => setOpen(true)}>{children}</button>
      {open && <FormModal title="Are you sure?" submit={action} onClose={() => setOpen(false)} onSubmit={async () => { await onConfirm(); return true }}><p>{question}</p></FormModal>}
    </>
  )
}

/** Closes a popover on outside click or Escape. */
export function usePopover() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [open])
  return { open, setOpen, ref }
}
