import { ImagePlus, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { ACCEPT, checkImage, MAX_SHOTS } from '../lib/upload'
import { useToast } from './Toast'
import { Modal } from './ui'

const cache = new Map<string, { url: string; exp: number }>()

/** Screenshots live in a private bucket, so each view uses a short-lived signed link. */
export function Shots({ paths }: { paths: string[] }) {
  const [, redraw] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const key = paths.join('|')
  useEffect(() => {
    const need = key.split('|').filter((p) => p && (cache.get(p)?.exp ?? 0) < Date.now())
    if (!need.length) return
    let on = true
    void supabase.storage.from('screenshots').createSignedUrls(need, 3600).then(({ data }) => {
      data?.forEach((d) => { if (d.signedUrl && d.path) cache.set(d.path, { url: d.signedUrl, exp: Date.now() + 3_000_000 }) })
      if (on) redraw((n) => n + 1)
    })
    return () => { on = false }
  }, [key])
  if (!paths.length) return null
  return (
    <div className="shots">
      {paths.map((p, i) => {
        const url = cache.get(p)?.url
        return <button type="button" key={p} onClick={() => url && setOpen(url)} aria-label={`Open screenshot ${i + 1}`}>{url && <img src={url} alt="" loading="lazy" />}</button>
      })}
      {open && <Modal title="Screenshot" wide onClose={() => setOpen(null)}><img className="shot-full" src={open} alt="Submitted screenshot" /></Modal>}
    </div>
  )
}

export function ShotPicker({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  const toast = useToast()
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])
  const add = (list: FileList | null) => {
    const good = [...(list ?? [])].filter((f) => { const e = checkImage(f); if (e) toast(e, 'error'); return !e })
    if (files.length + good.length > MAX_SHOTS) toast(`Up to ${MAX_SHOTS} screenshots`, 'error')
    onChange([...files, ...good].slice(0, MAX_SHOTS))
  }
  return (
    <div className="shots">
      {previews.map((u, i) => <span key={u}><img src={u} alt={files[i]?.name} /><button type="button" className="shot-x" onClick={() => onChange(files.filter((_, j) => j !== i))} aria-label="Remove screenshot"><X size={12} /></button></span>)}
      {files.length < MAX_SHOTS && <label className="btn small"><ImagePlus size={15} /> Add screenshots<input type="file" multiple accept={ACCEPT} className="sr" onChange={(e) => { add(e.target.files); e.target.value = '' }} /></label>}
    </div>
  )
}
