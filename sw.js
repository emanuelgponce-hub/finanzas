/**
 * Service worker: guarda la "cáscara" de la app (HTML, estilos, código, íconos)
 * para que abra rápido y aunque no haya señal. Los datos siempre se piden en vivo.
 * Si cambiás algún archivo de la app, subí el número de VERSION para que se actualice.
 */
const VERSION = 'finanzas-v1';
const ARCHIVOS = [
  './',
  'index.html',
  'estilos.css',
  'app.js',
  'manifest.webmanifest',
  'iconos/icono-192.png',
  'iconos/icono-512.png',
  'iconos/apple-touch-icon.png',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  // Solo atendemos archivos propios (GET). La API de Apps Script va directo a internet.
  if (ev.request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Primero la red (así ves siempre la última versión); si no hay señal, lo guardado.
  ev.respondWith(
    fetch(ev.request)
      .then((resp) => {
        const copia = resp.clone();
        caches.open(VERSION).then((c) => c.put(ev.request, copia));
        return resp;
      })
      .catch(() => caches.match(ev.request).then((r) => r || caches.match('index.html')))
  );
});
