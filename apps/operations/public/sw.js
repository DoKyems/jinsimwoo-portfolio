const CACHE = 'jinsimwoo-shell-v6';
const SHELL_ASSETS = [
  '/offline.html',
  '/logo-transparent.png',
  '/icon-192.png',
  '/icon-512.png',
];
async function offlineResponse() {
  try {
    const cached = await caches.match('/offline.html');
    if (cached) return cached;
  } catch {}
  // Cache eviction or a failed icon download must not leave a home-screen
  // navigation without a Response. Never cache authenticated app HTML.
  return new Response(
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>진심우 · 연결 확인</title><body style="font-family:sans-serif;padding:32px;line-height:1.6"><h1>연결을 확인해 주세요</h1><p>인터넷 연결 후 다시 열어 주세요.</p><a href="/">다시 열기</a></body></html>',
    {
      status: 503,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    },
  );
}
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.allSettled(SHELL_ASSETS.map((url) => cache.add(url))),
      )
      .catch(() => {}),
  );
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      (self.registration?.getNotifications?.() || Promise.resolve([])).then((notifications) => {
        for (const notice of notifications)
          if (/^reservation:[^:]+:[0-9a-f]{48}:/.test(notice.tag)) notice.close();
      }).catch(() => {}),
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => k.startsWith('jinsimwoo-') && k !== CACHE)
              .map((k) => caches.delete(k)),
          ),
        )
        .catch(() => {}),
    ]),
  );
});
self.addEventListener('fetch', (event) => {
  if (
    event.request.method !== 'GET' ||
    new URL(event.request.url).origin !== self.location.origin ||
    new URL(event.request.url).pathname.startsWith('/api/')
  )
    return;
  if (event.request.mode === 'navigate')
    event.respondWith(fetch(event.request).catch(offlineResponse));
  else if (
    ['/logo-transparent.png', '/icon-192.png', '/icon-512.png'].includes(
      new URL(event.request.url).pathname,
    )
  )
    event.respondWith(
      caches
        .match(event.request)
        .catch(() => undefined)
        .then((cached) => cached || fetch(event.request)),
    );
});
self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let data;
      try {
        data = event.data.json();
      } catch {
        return;
      }
      if (!data || typeof data !== 'object') return;
      if (/^reservation:[^:]+:[0-9a-f]{48}:/.test(data.eventId)) return;
      const expiresAt = Number.isFinite(data.expiresAt)
        ? data.expiresAt
        : (data.at || Date.now()) + 120000;
      if (Date.now() >= expiresAt) return;
      let cache;
      const key = new Request(
        new URL(
          '/push-seen/' + encodeURIComponent(data.eventId),
          self.location.origin,
        ),
      );
      // CacheStorage is optional on constrained/evicted mobile storage. It must
      // never prevent a user-visible notification from being displayed.
      try {
        cache = await caches.open(CACHE);
        if (await cache.match(key)) return;
      } catch {}
      await self.registration.showNotification(data.title || '진심우', {
        body: data.body || '새 배정표를 확인해 주세요.',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: data.eventId,
        data: { url: '/' },
      });
      // Commit deduplication only after successful display, so a failed display
      // does not permanently suppress the same event on retry.
      try {
        await cache?.put(key, new Response(String(Date.now())));
        for (const item of ((await cache?.keys()) || []).filter((x) =>
          x.url.includes('/push-seen/'),
        )) {
          const stored = await cache.match(item);
          if (stored && Date.now() - Number(await stored.text()) > 86400000)
            await cache.delete(item);
        }
      } catch {}
      try {
        for (const client of await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        })) {
          try {
            client.postMessage({ type: 'rotation-push', ...data });
          } catch {}
        }
      } catch {}
    })(),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      if (list.length) {
        await list[0].focus();
        list[0].postMessage({ type: 'refresh' });
      } else await self.clients.openWindow('/');
    })(),
  );
});
