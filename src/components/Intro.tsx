import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const FADE_MS = 800
const STALL_MS = 5000

/** Plays the logo video over the app on every page load, then fades out. It sits above the router, so moving between pages never replays it. Any playback problem opens the page at once. */
export function Intro() {
  const [phase, setPhase] = useState<'play' | 'fade' | 'done'>('play')
  const video = useRef<HTMLVideoElement>(null)

  // Page content is hidden, unfocusable and unscrollable until the fade starts.
  useEffect(() => {
    if (phase !== 'play') return
    const root = document.getElementById('root')!, html = document.documentElement
    root.inert = true
    html.style.overflow = 'hidden'
    return () => { root.inert = false; html.style.overflow = '' }
  }, [phase])

  useEffect(() => {
    const v = video.current
    if (phase !== 'play' || !v) return
    v.muted = true
    v.play().catch((e: DOMException) => { if (e.name !== 'AbortError') setPhase('done') })
    // A stalled download must not trap the visitor. Hidden tabs pause video, so they don't count.
    let last = 0, still = 0
    const timer = setInterval(() => {
      if (document.hidden || v.currentTime !== last) { last = v.currentTime; still = 0 }
      else if ((still += 500) >= STALL_MS) setPhase('done')
    }, 500)
    return () => clearInterval(timer)
  }, [phase])

  useEffect(() => {
    if (phase !== 'fade') return
    const timer = setTimeout(() => setPhase('done'), FADE_MS)
    return () => clearTimeout(timer)
  }, [phase])

  if (phase === 'done') return null
  return createPortal(
    <div className={`intro ${phase}`} style={{ transitionDuration: `${FADE_MS}ms` }} aria-hidden="true">
      <video ref={video} src="/zxn-intro.mp4" autoPlay muted playsInline preload="auto" disablePictureInPicture
        onEnded={() => setPhase('fade')} onError={() => setPhase('done')} />
    </div>, document.body)
}
