// Deixa a interface abrir sem rede. Os dados offline (cartões e respostas) ficam em offline.js.
const CACHE = 'italiano500-v4';
const SHELL = ['/', '/app.css', '/app.js', '/util.js', '/voz.js', '/selecao.js', '/exercicios.js', '/offline.js', '/treino.js', '/mapa.js', '/bloco.js', '/erros.js', '/historias.js',
  '/manifest.webmanifest', '/icons/icon-192.png'];
const FONTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

/** Rede primeiro, para nunca mostrar versão velha; fora de casa o endereço local não responde, daí o limite. */
async function shell(req) {
  const cache = await caches.open(CACHE);
  const key = req.mode === 'navigate' ? '/' : req;
  try {
    const res = await fetch(req, { signal: AbortSignal.timeout(2500) });
    if (res.ok) await cache.put(key, res.clone());
    return res;
  } catch {
    return (await cache.match(key)) ?? Response.error();
  }
}
async function font(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  await cache.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (FONTS.includes(url.origin)) return e.respondWith(font(e.request));
  if (url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.endsWith('.crt')) return;
  e.respondWith(shell(e.request));
});
