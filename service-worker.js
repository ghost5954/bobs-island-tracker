const CACHE_NAME = "bob-island-tracker-v7";
const APP_URL = new URL("./", self.registration.scope);
const APP_FILES = [
  "index.html",
  "presentation.html",
  "styles.css",
  "app.js",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/apple-touch-icon.png",
].map((file) => new URL(file, APP_URL).href);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith("bob-island-tracker-") && key !== CACHE_NAME)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  const basePath = new URL("./", self.registration.scope).pathname;
  if (!new URL(request.url).pathname.startsWith(basePath)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (!response.ok) return response;
          const indexUrl = new URL("index.html", APP_URL).href;
          return caches.open(CACHE_NAME)
            .then((cache) => cache.put(indexUrl, response.clone()))
            .then(() => response);
        })
        .catch(() => caches.match(new URL("index.html", APP_URL).href)),
    );
    return;
  }

  event.respondWith(
    caches.match(request)
      .then((cached) => cached || fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })),
  );
});
