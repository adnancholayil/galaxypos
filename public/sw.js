const SHELL_CACHE = 'galaxy-pos-shell-v3'
const ASSET_CACHE = 'galaxy-pos-assets-v3'

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.png',
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE_URLS))
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== ASSET_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') {
    return
  }

  const url = new URL(request.url)

  // Never intercept cross-origin requests (Supabase Auth, external fonts/CDNs)
  if (url.origin !== self.location.origin) {
    return
  }

  // Never cache authenticated POS API data, stock, bills, or session responses
  if (url.pathname.startsWith('/api/')) {
    return
  }

  // SPA navigation requests: network-first, fall back to cached shell when offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const ct = res.headers.get('content-type') || ''
          if (res.ok && res.type === 'basic' && ct.includes('text/html')) {
            const copy = res.clone()
            caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', copy))
          }
          return res
        })
        .catch(() => caches.match('/index.html'))
    )
    return
  }

  // Static assets (/assets/*, icons, manifest): cache-first with background refresh
  if (url.pathname === '/sw.js') {
    return
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone()
            caches.open(ASSET_CACHE).then((cache) => cache.put(request, copy))
          }
          return res
        })
        .catch(() => cached)

      return cached || networkFetch
    })
  )
})
