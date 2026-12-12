// ownledger service worker: keeps the app's own files so the dashboard opens at once.
// It never touches /api, /mcp, /authorize, /oauth or /auth (those are not matched below, so the browser handles them).
const CACHE = "ownledger-__BUILD__";
const FILES = /^\/(static\/.+|icon\.svg|icon-\d+\.png|icon-maskable-512\.png|apple-touch-icon\.png|manifest\.webmanifest)$/;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("ownledger-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  if (p === "/" || p === "/index.html") {
    // network first, the saved copy only when offline or the network fails
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) {
            const copy = res.clone();
            void caches.open(CACHE).then((c) => c.put("/", copy));
          }
          return res;
        })
        .catch(() => caches.match("/").then((hit) => hit ?? Response.error())),
    );
    return;
  }
  if (FILES.test(p)) {
    // cache first: /static files have a hash in their name and never change
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              void caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});
