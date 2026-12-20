// Caches the app shell, and the library files it loads from cdn.jsdelivr.net, so the app opens offline.
// Model weights are cached separately by the model runtime in the browser's Cache Storage.
const SHELL = "ohseearr-shell-v6", CDN = "ohseearr-cdn-v1";
const FILES = [
  "./", "index.html", "manifest.webmanifest", "css/app.css",
  "js/pwa.js",
  "js/ai/claude.js",
  "js/app.js",
  "js/constants.js",
  "js/dom.js",
  "js/events.js",
  "js/format.js",
  "js/naming.js",
  "js/ocr/image.js",
  "js/ocr/ink.js",
  "js/ocr/models.js",
  "js/ocr/tesseract.js",
  "js/ocr/vote.js",
  "js/pdf/build.js",
  "js/pdf/compress.js",
  "js/pipeline.js",
  "js/settings.js",
  "js/text/dates.js",
  "js/text/keywords.js",
  "js/text/summarise.js",
  "js/ui/cards.js",
  "js/ui/checker.js",
  "js/ui/layout.js",
  "js/ui/tiles.js",
  "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png", "icons/logo.svg", "fonts/SourceSerif4-latin.woff2", "fonts/SourceSerif4-italic-latin.woff2"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => (k.startsWith("ohseearr-")) && k !== SHELL && k !== CDN).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin === location.origin) {
    // network first so updates arrive, with the cached copy as the offline fallback
    e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(SHELL).then(c => c.put(r, cp)); } return res; })
      .catch(() => caches.match(r).then(m => m || (r.mode === "navigate" ? caches.match("index.html") : Response.error()))));
  } else if (u.hostname === "cdn.jsdelivr.net") {
    // library files are versioned, so cache first
    e.respondWith(caches.open(CDN).then(async c => {
      const hit = await c.match(r); if (hit) return hit;
      const res = await fetch(r);
      if (res.ok || res.type === "opaque") c.put(r, res.clone());
      return res;
    }));
  }
});
