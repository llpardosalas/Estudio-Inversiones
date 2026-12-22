/* Estudio · Inversiones — service worker: hace la web instalable y permite abrirla sin conexión.
   Ficheros de la web y datos: primero la red (siempre lo último) y, si no hay conexión, la copia guardada.
   Librerías del CDN: la copia guardada al momento y se renueva por detrás.
   Nunca guarda llamadas a otras webs (GitHub, Finnhub, Binance…): los datos privados no pasan por aquí. */
const CACHE = "estudio-v6";
const BASE = [
  "./", "index.html", "css/style.css", "css/diseno.css", "js/diseno.js", "manifest.webmanifest", "img/logo.svg", "img/icon-180.png", "img/icon-192.png", "img/icon-512.png",
  "js/sincronizar.js", "js/app.js", "js/tecnico.js", "js/noticias.js", "js/ratios.js", "js/empresas.js", "js/score.js",
  "js/editor-texto.js", "js/ficha.js", "js/inicio.js", "js/analisis.js", "js/cartera.js", "js/cartera-analisis.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const mismoSitio = url.origin === self.location.origin;
  const cdn = url.hostname === "cdn.jsdelivr.net";
  if (!mismoSitio && !cdn) return;

  if (cdn) {
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const guardada = await c.match(req);
      const red = fetch(req).then((r) => { if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r; }).catch(() => guardada);
      return guardada || red;
    }));
    return;
  }

  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      const r = await fetch(req, { cache: "no-cache" });
      if (r.ok) c.put(req, r.clone());
      return r;
    } catch (err) {
      const guardada = await c.match(req, { ignoreSearch: true });
      if (guardada) return guardada;
      if (req.mode === "navigate") return (await c.match("index.html")) || Response.error();
      return Response.error();
    }
  })());
});
