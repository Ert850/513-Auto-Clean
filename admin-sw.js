/* Lets the team app (/admin) open with no signal. The network always comes
   first, so a new version shows up right away; the saved copy is only for when
   there's nothing else. It never touches /api, another page or a customer. */
const SAVED = 'team-app-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith('team-app-') && k !== SAVED).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const page = e.request.mode === 'navigate';
  if (page && !/^\/admin(\.html)?$/.test(u.pathname)) return;
  const key = page ? '/admin' : e.request.url;
  e.respondWith((async () => {
    const box = await caches.open(SAVED);
    try {
      const r = await fetch(e.request);
      if (r.ok && !r.redirected) {
        await box.put(key, r.clone());
        // An older ?v= of the same file isn't needed any more.
        if (!page) for (const k of await box.keys()) { const o = new URL(k.url); if (o.pathname === u.pathname && o.search !== u.search) box.delete(k); }
      }
      return r;
    } catch (err) {
      const saved = await box.match(key);
      if (saved) return saved;
      throw err;
    }
  })());
});
