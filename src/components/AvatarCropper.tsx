import { ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type SyntheticEvent } from 'react'
import { useToast } from './Toast'
import { Modal } from './ui'

const OUT = 512, MAX_ZOOM = 4
interface View { x: number; y: number; zoom: number }

/** Lets the user position a picture inside a circle and returns that square as a 512px JPEG. Offsets are fractions of the stage, so the result matches at any screen size. */
export function AvatarCropper({ file, onClose, onSave }: { file: File; onClose: () => void; onSave: (f: File) => Promise<boolean> }) {
  const toast = useToast()
  const [url, setUrl] = useState('')
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 })
  const [busy, setBusy] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())

  useEffect(() => {
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])

  const iw = img?.naturalWidth ?? 1, ih = img?.naturalHeight ?? 1, short = Math.min(iw, ih)
  // Zoom keeps the circle's centre fixed, and the picture always covers the whole circle.
  const change = (f: (v: View) => View) => setView((v) => {
    const n = f(v), zoom = Math.min(MAX_ZOOM, Math.max(1, n.zoom)), k = zoom / v.zoom
    const mx = ((iw / short) * zoom - 1) / 2, my = ((ih / short) * zoom - 1) / 2
    return { zoom, x: Math.min(mx, Math.max(-mx, n.x * k)), y: Math.min(my, Math.max(-my, n.y * k)) }
  })
  const latest = useRef(change)
  latest.current = change

  useEffect(() => {
    const el = stage.current!
    const wheel = (e: WheelEvent) => { e.preventDefault(); latest.current((v) => ({ ...v, zoom: v.zoom * Math.exp(-e.deltaY * 0.0015) })) }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  const spread = () => { const [a, b] = [...pointers.current.values()]; return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0 }
  const down = (e: PointerEvent) => {
    if (pointers.current.size > 1) return
    stage.current!.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  const move = (e: PointerEvent) => {
    const old = pointers.current.get(e.pointerId)
    if (!old) return
    const before = spread(), count = pointers.current.size, size = stage.current!.clientWidth
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const dx = (e.clientX - old.x) / size / count, dy = (e.clientY - old.y) / size / count
    const ratio = before ? spread() / before : 1
    change((v) => ({ x: v.x + dx, y: v.y + dy, zoom: v.zoom * ratio }))
  }
  const up = (e: PointerEvent) => { pointers.current.delete(e.pointerId) }
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-0.03, 0], ArrowRight: [0.03, 0], ArrowUp: [0, -0.03], ArrowDown: [0, 0.03] }[e.key]
    if (step) { e.preventDefault(); change((v) => ({ ...v, x: v.x + step[0], y: v.y + step[1] })) }
    else if (e.key === '+' || e.key === '=') change((v) => ({ ...v, zoom: v.zoom + 0.1 }))
    else if (e.key === '-') change((v) => ({ ...v, zoom: v.zoom - 0.1 }))
  }

  const save = async () => {
    if (!img) return
    setBusy(true)
    const c = document.createElement('canvas')
    c.width = c.height = OUT
    const g = c.getContext('2d')!, side = short / view.zoom
    g.fillStyle = '#1c242d' // behind transparent pictures, since JPEG has no transparency
    g.fillRect(0, 0, OUT, OUT)
    g.imageSmoothingQuality = 'high'
    g.drawImage(img, iw / 2 - view.x * side - side / 2, ih / 2 - view.y * side - side / 2, side, side, 0, 0, OUT, OUT)
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92))
    if (!blob) toast('Could not process this picture', 'error')
    const ok = !!blob && await onSave(new File([blob], 'avatar.jpg', { type: 'image/jpeg' }))
    setBusy(false)
    if (ok) onClose()
  }

  const close = () => { if (!busy) onClose() }
  return (
    <Modal title="Position your picture" onClose={close}>
      <div className="form">
        <div ref={stage} className="crop" tabIndex={0} role="group" aria-label="Picture position. Use the arrow keys to move and plus or minus to zoom."
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys}>
          {url && <img src={url} alt="" draggable={false}
            style={{ width: `${(iw / short) * view.zoom * 100}%`, height: `${(ih / short) * view.zoom * 100}%`, left: `${50 + view.x * 100}%`, top: `${50 + view.y * 100}%`, opacity: img ? 1 : 0 }}
            onLoad={(e: SyntheticEvent<HTMLImageElement>) => setImg(e.currentTarget)}
            onError={() => { toast('This picture could not be opened', 'error'); onClose() }} />}
          <i />
        </div>
        <div className="crop-zoom">
          <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => change((v) => ({ ...v, zoom: v.zoom - 0.25 }))}><ZoomOut size={18} /></button>
          <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={view.zoom} aria-label="Zoom" onChange={(e) => { const zoom = +e.target.value; change((v) => ({ ...v, zoom })) }} />
          <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => change((v) => ({ ...v, zoom: v.zoom + 0.25 }))}><ZoomIn size={18} /></button>
        </div>
        <small className="crop-hint">Drag to position. Scroll, pinch or use the slider to zoom.</small>
        <footer><button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button><button type="button" className="btn primary" disabled={busy || !img} onClick={() => void save()}>{busy ? 'Saving…' : 'Save picture'}</button></footer>
      </div>
    </Modal>
  )
}
