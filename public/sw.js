// Lexivane service worker. This file is a template: site/build.mjs replaces the two
// placeholders below and writes the result to dist/sw.js. Do not register this
// source file directly.
//
// Strategy
//   navigation inside /app/      network, then the cached app shell (the workspace opens offline)
//   other navigations            network first, then cache, then the offline page
//   hashed build assets          cache first (the address changes when the content does)
//   other same-origin GET        stale-while-revalidate
//   cross-origin or non-GET      never touched
const VERSION = '__CACHE_VERSION__'
const PRECACHE = __PRECACHE__
const HAS_APP = __HAS_APP__

const PREFIX = 'lexivane-'
const STATIC = `${PREFIX}static-${VERSION}`
const RUNTIME = `${PREFIX}runtime-${VERSION}`
const APP_SHELL = '/app/'
const OFFLINE = '/offline/'
// Vite writes content-hashed files into /app/assets/; the site's own CSS and JS carry ?v=<hash>
const isHashed = (url) => url.pathname.startsWith('/app/assets/') || (url.pathname.startsWith('/assets/') && url.searchParams.has('v'))

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC)
      // one missing file must not stop the install, so every URL is added on its own
      .then((cache) => Promise.allSettled(PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' })))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== STATIC && k !== RUNTIME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

const fromCache = (request, options) => caches.match(request, options)

async function put(cacheName, request, response) {
  if (response && response.ok && response.type === 'basic') {
    const cache = await caches.open(cacheName)
    await cache.put(request, response.clone())
  }
  return response
}

async function appNavigation(request) {
  try {
    return await fetch(request)
  } catch {
    return (await fromCache(APP_SHELL)) || (await fromCache(OFFLINE)) || Response.error()
  }
}

async function pageNavigation(request) {
  try {
    return await put(RUNTIME, request, await fetch(request))
  } catch {
    return (await fromCache(request, { ignoreSearch: true })) || (await fromCache(OFFLINE)) || Response.error()
  }
}

async function cacheFirst(request) {
  return (await fromCache(request)) || put(RUNTIME, request, await fetch(request))
}

async function staleWhileRevalidate(request) {
  const cached = await fromCache(request)
  const fresh = fetch(request).then((response) => put(RUNTIME, request, response))
  if (cached) {
    fresh.catch(() => {})
    return cached
  }
  return fresh
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (request.headers.has('range')) return

  const inApp = url.pathname === '/app' || url.pathname.startsWith('/app/')
  if (request.mode === 'navigate') {
    event.respondWith(inApp && HAS_APP ? appNavigation(request) : pageNavigation(request))
    return
  }
  if (isHashed(url)) {
    event.respondWith(cacheFirst(request))
    return
  }
  event.respondWith(staleWhileRevalidate(request))
})
