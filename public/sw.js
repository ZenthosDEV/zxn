// Stores the offline page and its logo, and nothing else. It never touches Supabase requests, sign-ins, screenshots or
// app files, so no user data is cached and nobody is left on an old version. Change the name when those files change.
const CACHE = 'zxn-offline-1'
const FILES = ['/offline.html', '/zxn-logo.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('zxn-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.mode === 'navigate') {
    e.respondWith(fetch(request).catch(async () => (await caches.match('/offline.html')) ?? Response.error()))
  } else if (new URL(request.url).pathname === '/zxn-logo.png' && new URL(request.url).origin === self.location.origin) {
    e.respondWith(fetch(request).catch(async () => (await caches.match('/zxn-logo.png')) ?? Response.error()))
  }
})
