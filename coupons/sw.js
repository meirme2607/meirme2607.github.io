// בכל שינוי באפליקציה מעלים את מספר הגרסה, והטלפון יוריד את החדשה.
const CACHE = 'coupons-14';
const FILES = ['./', 'index.html', 'app.js', 'look.js', 'parse.js', 'manifest.webmanifest', 'style.css',
  'font-he-400.woff2', 'font-he-500.woff2', 'font-he-600.woff2', 'font-he-700.woff2',
  'font-la-400.woff2', 'font-la-500.woff2', 'font-la-600.woff2', 'font-la-700.woff2',
  'font-rh-500.woff2', 'font-rh-700.woff2', 'font-rl-500.woff2', 'font-rl-700.woff2',
  'font-al-he-400.woff2', 'font-al-he-700.woff2', 'font-al-la-400.woff2', 'font-al-la-700.woff2',
  'font-as-he.woff2', 'font-as-la.woff2', 'font-hb-he.woff2', 'font-hb-la.woff2',
  'font-nt-he.woff2', 'font-nt-la.woff2', 'font-rb-he.woff2', 'font-rb-la.woff2',
  'font-vr-he.woff2', 'font-vr-la.woff2',
  'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('coupons-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE)
    .then(c => c.match(e.request, { ignoreSearch: true }))
    .then(hit => hit || fetch(e.request)));
});
