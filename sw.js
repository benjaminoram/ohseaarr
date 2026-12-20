// Caches the app shell, and the library files it loads from cdn.jsdelivr.net, so the app opens offline.
// Model weights are cached separately by the model runtime in the browser's Cache Storage.
const SHELL = "ohseearr-shell-v5", CDN = "ohseearr-cdn-v1";
const FILES = ["./", "index.html", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png", "icons/logo.svg", "fonts/SourceSerif4-latin.woff2", "fonts/SourceSerif4-italic-latin.woff2"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => (k.startsWith("ocr-pdf-") || k.startsWith("ohseearr-")) && k !== SHELL && k !== CDN).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin === location.origin) {
    // network first so updates arrive, with the cached copy as the offline fallback
    e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(SHELL).then(c => c.put(r, cp)); } return res; })
      .catch(() => caches.match(r).then(m => m || caches.match("index.html"))));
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
