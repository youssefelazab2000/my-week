const CACHE = 'my-week-v1';
const FILES = ['./', 'index.html', 'style.css', 'config.js', 'core.js', 'app.js', 'sync.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
const SDK = 'https://www.gstatic.com/firebasejs/';
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
// Fresh copy when the network answers quickly, saved copy otherwise.
self.addEventListener('fetch', e => {
  const url = e.request.url;
  if (e.request.method !== 'GET' || !(url.startsWith(self.location.origin) || url.startsWith(SDK))) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; });
    const slow = new Promise(res => setTimeout(res, 3000));
    try { const r = await Promise.race([net, slow]); if (r && r.ok) return r; } catch {}
    return (await cache.match(e.request, { ignoreSearch: true })) || net;
  })());
});
