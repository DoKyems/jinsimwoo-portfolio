const CACHE = "jinsimwoo-menu-v9";
const SHELL = ["/", "/logo.png", "/icon-192.png", "/icon-512.png", "/manifest.webmanifest"];
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("jinsimwoo-menu-") && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const menu = url.pathname === "/api/menu";
  const photo = url.pathname.startsWith("/api/photos/");
  const versionedAsset =
    url.pathname.startsWith("/_next/static/") && /\.(js|css)$/.test(url.pathname);
  const font = url.pathname.startsWith("/fonts/") && /\.woff2?$/.test(url.pathname);
  const asset =
    !url.pathname.startsWith("/api/") &&
    (/\.(js|css|png|svg|webmanifest|woff2?)$/.test(url.pathname) || request.mode === "navigate");
  if (!menu && !photo && !asset) return;
  event.respondWith(
    (async () => {
      if (versionedAsset || font || photo) {
        try {
          const cache = await caches.open(CACHE);
          const saved = await cache.match(request);
          if (saved) return saved;
        } catch {
          /* A disabled or full cache must not prevent a network request. */
        }
      }
      try {
        const response = await fetch(request);
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(
            (async () => {
              try {
                const cache = await caches.open(CACHE);
                await cache.put(request, copy);
                if (photo) {
                  const keys = (await cache.keys()).filter((key) =>
                    new URL(key.url).pathname.startsWith("/api/photos/"),
                  );
                  if (keys.length > 200) await cache.delete(keys[0]);
                }
              } catch {
                /* Cache space must not prevent showing the current menu. */
              }
            })(),
          );
        }
        return response;
      } catch {
        try {
          const cache = await caches.open(CACHE);
          const saved = await cache.match(request);
          if (saved) {
            if (menu) {
              const headers = new Headers(saved.headers);
              headers.set("X-Menu-Offline", "1");
              return new Response(saved.body, { status: saved.status, headers });
            }
            return saved;
          }
          if (request.mode === "navigate") {
            const root = await cache.match("/");
            if (root) return root;
          }
        } catch {}
        return new Response(
          menu
            ? JSON.stringify({ error: "인터넷 연결 후 메뉴를 불러와 주세요." })
            : "인터넷 연결 후 다시 시도해 주세요.",
          {
            status: 503,
            headers: { "Content-Type": menu ? "application/json" : "text/plain; charset=utf-8" },
          },
        );
      }
    })(),
  );
});
