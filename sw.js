// Service worker: caches the app files so it loads offline.
// Strategy: serve from cache immediately, refresh the cache from the network
// in the background. A change you deploy shows up on the *second* open.
// Bump CACHE when the file list changes.

const CACHE = 'carduretor-v139';
const FILES = [
  './',
  'index.html',
  'styles.css',
  'db.js',
  'richtext.js', 'cardency.js', 'cosmetics.js', 'dialogs.js', 'drag.js', 'games.js', 'cardship.js', 'defense.js', 'carddoku.js', 'sweeper.js', 'shooter.js',
  'app.js',
  'sync.js',
  'manifest.json',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', event => {
  // cache: 'reload' skips the browser's HTTP cache so a fresh deploy is never stored stale.
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE).then(async cache => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req)
        .then(res => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
