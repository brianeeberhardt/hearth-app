const CACHE = "hearth-v12";
const PRECACHE = [
  "./",
  "./index.html",
  "./styles.css",
  "./splash.css",
  "./app.js",
  "./js/splash.js",
  "./js/series.js",
  "./js/bookstore.js",
  "./js/backupNudge.js",
  "./assets/hearth-splash-poster.jpg",
  "./manifest.json",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./vendor/html5-qrcode.min.js",
  "./js/model.js",
  "./js/db.js",
  "./js/catalog.js",
  "./js/covers.js",
  "./js/backup.js",
  "./js/sample.js",
  "./js/scanner.js",
  "./js/ada.js",
  "./js/discover.js",
  "./js/coverScan.js",
  "./js/help.js",
  "./vendor/tesseract.min.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (req.headers.has("range") || url.pathname.endsWith(".mp4")) return;
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetched = fetch(req)
        .then((res) => {
          if (res.ok && url.origin === location.origin) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      if (url.origin !== location.origin) return fetched.catch(() => cached);
      return cached || fetched;
    })
  );
});
