/* Service worker de la Caja de Angie's Secret: guarda la pantalla en el celular para que abra sin internet.
   Nunca guarda respuestas de /api/ (ventas, inventario, notas, precios ni la clave). Al cambiar VERSION se renueva todo. */
const VERSION = "caja-15";
const ARCHIVOS = ["/caja/", "/caja/caja.css", "/caja/caja.js", "/caja/entender.js", "/caja/lector.js", "/caja/manifest.webmanifest", "/caja/icono-192.png", "/caja/icono-512.png", "/caja/icono-maskable-512.png", "/caja/apple-touch-icon.png", "/caja/monograma.svg", "/js/datos.js"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // Primero la red (para ver siempre lo último); si no hay internet, lo guardado.
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok && ARCHIVOS.includes(url.pathname)) { const copia = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copia)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("/caja/")))
  );
});
