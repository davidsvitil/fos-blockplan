// Service worker: malý skript v prohlížeči, díky kterému appka funguje i offline.
// Vždy zkusí nejdřív internet a uloženou kopii použije, jen když síť nejde nebo trvá moc dlouho.
// Nový plán se proto dostane k lidem sám, nic se tu nemusí přečíslovávat.
const CACHE = 'fos-blockplan-4';
const DATEIEN = ['./', 'style.css', 'app.js', 'plan.js', 'noten.js', 'konto.js', 'stunden.js', 'config.js', 'data/blockplan.json', 'manifest.webmanifest',
  'pismo/figtree-latin.woff2', 'pismo/figtree-latin-ext.woff2', 'ikony/ikona-180.png', 'ikony/ikona-192.png'];
const WARTEN = 3000;

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await c.addAll(DATEIEN.map(d => new Request(d, { cache: 'reload' })));
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  // Na davidsvitil.github.io můžou bydlet i jiné projekty, maž jen svoje staré kopie.
  for (const k of await caches.keys()) if (k.startsWith('fos-blockplan-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url), basis = new URL('./', self.location);
  if (e.request.method !== 'GET' || !url.href.startsWith(basis.href)) return;
  let pfad = url.pathname.slice(basis.pathname.length) || './';
  if (pfad === 'index.html') pfad = './';
  if (!DATEIEN.includes(pfad)) return;

  const netz = fetch(e.request.mode === 'navigate' ? e.request.url : e.request, { cache: 'no-cache' }).then(async r => {
    if (r.ok) await (await caches.open(CACHE)).put(pfad, r.clone());
    return r;
  });
  e.waitUntil(netz.catch(() => {}));
  e.respondWith((async () => {
    const kopie = await (await caches.open(CACHE)).match(pfad);
    if (!kopie) return netz;
    if (pfad.startsWith('pismo/')) return kopie;
    const uhr = new Promise(ok => setTimeout(ok, WARTEN, kopie));
    return Promise.race([netz.then(r => r.ok ? r : kopie, () => kopie), uhr]);
  })());
});
