const CACHE_NAME = "sop-company-app-20260811-editor-entry-v34";

// HTML pages: network-first to avoid serving stale app shells after deploys.
const HTML_PAGES = ["/", "/index.html", "/editor-v34.html", "/special-board.html", "/manifest.webmanifest"];

// Static assets with no version: cache-first
const STATIC_ASSETS = ["/icons/icon-192.svg", "/icons/icon-512.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll([...HTML_PAGES, ...STATIC_ASSETS]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: "window", includeUncontrolled: true }))
      .then((clients) => {
        clients.forEach((client) => {
          if (client.navigate) client.navigate(client.url);
        });
      })
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // API calls: always network, never cache
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(request));
    return;
  }

  // Old editor links must never reopen or cache the retired implementation.
  if (request.mode === "navigate" && /^\/(?:sop\/)?editor\.html$/.test(url.pathname)) {
    const target = new URL(request.url);
    target.pathname = url.pathname.replace(/editor\.html$/, "editor-v34.html");
    event.respondWith(Promise.resolve(Response.redirect(target.href, 307)));
    return;
  }

  // Versioned assets (?v=...): network-first, cache fallback.
  // Older builds reused version strings, so cache-first can keep obsolete JS alive.
  if (url.searchParams.has("v")) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(request)
          .then((response) => {
            cache.put(request, response.clone());
            return response;
          })
          .catch(() => cache.match(request))
      )
    );
    return;
  }

  // HTML pages: network-first, fallback to cached app shell when offline.
  if (request.mode === "navigate" || HTML_PAGES.includes(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(request)
          .then((response) => {
            cache.put(request, response.clone());
            return response;
          })
          .catch(() => cache.match(request))
      ).catch(() => caches.match("/index.html"))
    );
    return;
  }

  // Other static assets: cache-first
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          cache.put(request, response.clone());
          return response;
        });
      })
    )
  );
});
