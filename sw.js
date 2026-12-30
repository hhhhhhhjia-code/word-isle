// Cache only this public build. Cloud requests and user files never enter this cache.
const key = "word-isle-public-v2";
const files = [
  "./",
  "index.html",
  "app.js",
  "style.css",
  "mobile.css",
  "exams.js",
  "spanish.js",
  "fsrs.js",
  "icons.js",
  "cloud.js",
  "sync.js",
  "noto.woff2",
  "mark.svg",
  "manifest.webmanifest",
  "app-192.png",
  "app-512.png",
  "touch.png",
].map((f) => new URL(f, self.registration.scope).href);
self.addEventListener("install", (event) =>
  event.waitUntil(caches.open(key).then((cache) => cache.addAll(files))),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const old of await caches.keys())
        if (old.startsWith("word-isle-public-") && old !== key)
          await caches.delete(old);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || !files.includes(req.url)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(key);
      try {
        const res = await fetch(req);
        if (res.ok && !res.redirected) {
          try {
            await cache.put(req, res.clone());
          } catch {}
          return res;
        }
        return (await cache.match(req)) || res;
      } catch {
        return (await cache.match(req)) || Response.error();
      }
    })(),
  );
});
