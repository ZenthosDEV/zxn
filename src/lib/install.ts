import { useSyncExternalStore } from 'react'

/** Fired by Edge and Chrome when the site can be installed. They do not fire it once the app is installed. */
interface InstallEvent extends Event { prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }> }

let offer: InstallEvent | null = null
const watchers = new Set<() => void>()
const set = (e: InstallEvent | null) => { offer = e; watchers.forEach((w) => w()) }
const standalone = matchMedia('(display-mode: standalone)')

// Registered at startup, because the browser may offer before the Home Page is on screen.
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set(e as InstallEvent) })
addEventListener('appinstalled', () => set(null))
standalone.addEventListener('change', () => watchers.forEach((w) => w()))

if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {}) // the site works without it

const install = () => {
  const e = offer
  set(null) // each offer can be used once; the browser sends a new one if the user cancels
  void e?.prompt().catch(() => {})
}

/** Opens the browser's install dialog, or null when the app is installed or the browser cannot install it. */
export const useInstall = () => useSyncExternalStore(
  (w) => { watchers.add(w); return () => watchers.delete(w) },
  () => (offer && !standalone.matches ? install : null),
)
