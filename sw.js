// sw.js
// Modo sin conexión de la versión publicada. herramientas/publicar.mjs rellena VERSION y FILES.

const PREFIX = 'uni-tracker-';
const VERSION = '75e4917db97d';
const FILES = ["./","css/styles.css","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/icon.svg","icons/maskable-512.png","index.html","js/app.js","js/core/backup.js","js/core/calc.js","js/core/device.js","js/core/excel.js","js/core/next.js","js/core/offline.js","js/core/planData.js","js/core/pomodoro.js","js/core/sections.js","js/core/store.js","js/core/ui.js","js/core/utils.js","js/core/visual.js","js/modules/calendar.js","js/modules/courses.js","js/modules/dashboard.js","js/modules/focus.js","js/modules/grades.js","js/modules/notes.js","js/modules/plan.js","js/modules/record.js","js/modules/schedule.js","js/modules/settings.js","manifest.webmanifest"];
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (event) => {
  // cache: 'reload' evita guardar copias viejas de la caché del navegador
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  // Solo las cachés de esta app: el dominio de GitHub Pages se comparte con otros proyectos
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    if (request.mode === 'navigate') {
      // La portada es index.html. Otra dirección se manda a la raíz: servirla ahí mismo rompería las rutas relativas
      const root = self.registration.scope;
      if (url.pathname !== new URL(root).pathname) return Response.redirect(root, 302);
      const index = await cache.match('index.html');
      if (index) return index;
    }
    return fetch(request);
  }));
});
