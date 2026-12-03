// art-pulse service worker: caches the shell so the app opens offline (spec §6.3).
// sw-manifest.js is written after `next build` by scripts/sw-manifest.ts: self.SW = { id: BUILD_ID, files: [...] }.
importScripts('/sw-manifest.js');
const CACHE = 'shell-' + self.SW.id;

// `/` only when it is the shell: a logged-out install gets a redirect to /login, which must never be cached as `/`.
const cacheShell = (cache, res) => (res.ok && !res.redirected ? cache.put('/', res) : undefined);

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(self.SW.files);
    await fetch('/').then((r) => cacheShell(cache, r)).catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return; // never cache the API
  if (req.mode === 'navigate' && url.pathname === '/') {
    // The app shell: cached copy first so a slow network never holds the page (the edge can take seconds),
    // refreshed in the background. A logged-out refresh (redirect to /login) is never cached; the page's
    // first sync gets 401 and goes to /login itself.
    e.respondWith((async () => {
      const cached = await caches.match('/');
      const net = fetch(req).then((res) => {
        const copy = res.clone(); caches.open(CACHE).then((c) => cacheShell(c, copy));
        return res;
      });
      if (cached) { e.waitUntil(net.catch(() => {})); return cached; }
      return net.catch(() => Response.error());
    })());
    return;
  }
  if (req.mode === 'navigate') {
    // Other pages (/login): network first. Whatever the server answers passes through; offline → cached shell.
    e.respondWith(fetch(req).then((res) => {
      if (url.pathname === '/') { const copy = res.clone(); caches.open(CACHE).then((c) => cacheShell(c, copy)); }
      return res;
    }).catch(async () => (await caches.match('/')) || Response.error()));
    return;
  }
  if (/^\/(_next\/static|icons|fonts|sakuga-vfx)\//.test(url.pathname)) {
    // Hashed build files and vendored files never change between builds: cache first.
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
  }
});

// Background Sync (Android Chrome): the outbox lives in the page's Dexie, so ask an open page to run syncNow.
self.addEventListener('sync', (e) => {
  if (e.tag !== 'sync') return;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => cs.forEach((c) => c.postMessage('sync'))));
});
