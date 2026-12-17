// Service worker : met l'app en cache pour qu'elle marche sans réseau au stand.
const CACHE = 'fire-perf-v1';
const VOICES = ['left', 'right', 'front', 'back', 'up', 'down', 'one', 'two', 'three', 'four', 'five', 'red', 'blue', 'green', 'yellow', 'ready', 'standby'];
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'detector-worklet.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-180.png', ...VOICES.map((v) => `voice/${v}.wav`)];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Réseau d'abord (pour recevoir les mises à jour), cache si hors ligne.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
