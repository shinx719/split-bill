// При любом изменении файлов сайта увеличь версию, иначе телефоны не увидят обновление.
const PREFIX = 'split-bill-';
const CACHE = `${PREFIX}3`;
// Модуль распознавания большой, поэтому хранится отдельно и скачивается при первом
// сканировании. Меняй версию, только если обновил файлы в vendor/.
const VENDOR_CACHE = `${PREFIX}vendor-1`;
const FILES = ['./', 'style.css', 'app.js', 'calc.js', 'dom.js', 'image.js', 'receipt.js', 'scan.js', 'scan-ui.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys
      .filter((key) => key.startsWith(PREFIX) && key !== CACHE && key !== VENDOR_CACHE)
      .map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (new URL(event.request.url).pathname.includes('/vendor/')) {
    event.respondWith(fromVendor(event.request));
    return;
  }
  const wanted = event.request.mode === 'navigate' ? './' : event.request;
  event.respondWith(caches.open(CACHE)
    .then((cache) => cache.match(wanted))
    .then((hit) => hit ?? fetch(event.request)));
});

async function fromVendor(request) {
  const cache = await caches.open(VENDOR_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}
