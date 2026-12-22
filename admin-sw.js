/* Lets the team app (/admin) open with no signal, from the first visit on. The
   network comes first, so a new version shows up right away; the saved copy is
   for when there's nothing, or when the answer takes longer than 3 seconds. It
   only ever keeps the page, its own files and the guides' pictures: never /api, another page or
   anything about a customer. */
const SAVED = 'team-app-2', PICTURES = 'team-pictures-1';
const PAGE = '/admin';
const refs = (html) => [...html.matchAll(/(?:href|src)="([^":]+\.(?:css|js|png|webmanifest)(?:\?[^"]*)?)"/g)].map((m) => new URL(m[1], location.origin + PAGE).href);

/** Saves a page with every file it asks for. All or nothing, so an old file is never paired with a new page. */
async function save(r) {
  const box = await caches.open(SAVED), html = await r.text(), files = refs(html);
  const got = await Promise.all(files.map(async (u) => {
    const x = (await box.match(u)) || (await fetch(u));
    // Read to the end here: a browser holds six downloads open at most, so one left unread stops the rest.
    return [u, x.ok ? new Response(await x.blob(), { headers: { 'Content-Type': x.headers.get('Content-Type') || '' } }) : x];
  }));
  if (got.some(([, x]) => !x.ok)) return;
  await Promise.all(got.map(([u, x]) => box.put(u, x)));
  await box.put(PAGE, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  const keep = new Set([...files, location.origin + PAGE]);
  for (const k of await box.keys()) if (!keep.has(k.url)) await box.delete(k);
}
const fresh = async () => {
  const r = await fetch(PAGE, { credentials: 'same-origin' });
  return r.ok && r.redirected ? new Response(await r.blob(), { headers: { 'Content-Type': 'text/html; charset=utf-8' } }) : r;
};

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(fresh().then((r) => r.ok && save(r)).catch(() => {})); });
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith('team-app-') && k !== SAVED).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') {
    if (!/^\/admin(\.html)?$/.test(u.pathname)) return;
    e.respondWith((async () => {
      const saved = await (await caches.open(SAVED)).match(PAGE);
      const live = fresh().then((r) => { if (r.ok) e.waitUntil(save(r.clone()).catch(() => {})); return r; });
      if (!saved) return live;
      e.waitUntil(live.catch(() => {}));
      return Promise.race([live.then((r) => (r.ok ? r : saved), () => saved), new Promise((ok) => setTimeout(ok, 3000, saved))]);
    })());
    return;
  }
  // A guide's pictures: kept once they've been seen, so an opened guide is whole with no signal.
  if (/^\/images\/(?:ba|guide)-[a-z0-9-]+\.webp$/.test(u.pathname)) {
    e.respondWith(caches.open(PICTURES).then(async (box) => {
      const live = fetch(e.request).then((r) => { if (r.ok) e.waitUntil(box.put(e.request.url, r.clone()).catch(() => {})); return r; });
      const saved = await box.match(e.request.url);
      if (!saved) return live;
      e.waitUntil(live.catch(() => {}));
      return saved;
    }));
    return;
  }
  // A file named with its own version never changes, so the saved one is as good as the network's.
  e.respondWith(caches.open(SAVED).then((box) => box.match(e.request.url)).then((x) => x || fetch(e.request)));
});
