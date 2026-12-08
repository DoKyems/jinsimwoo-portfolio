import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
const source = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
async function run({ fetchImpl, cache, cacheOpen, request = new Request("https://menu.test/api/menu") }) {
  const events = {},
    waits = [];
  let response;
  vm.runInNewContext(source, {
    self: {
      location: { origin: "https://menu.test" },
      addEventListener: (name, handler) => (events[name] = handler),
    },
    caches: { open: cacheOpen ?? (async () => cache) },
    fetch: fetchImpl,
    URL,
    Response,
    Headers,
    JSON,
  });
  events.fetch({
    request,
    respondWith: (p) => {
      response = p;
    },
    waitUntil: (p) => waits.push(p),
  });
  const result = await response;
  await Promise.all(waits);
  return result;
}
for (const pathname of [
  "/_next/static/chunks/menu-app-a1b2c3.js",
  "/_next/static/css/index.a1b2c3.css",
  "/fonts/pretendard/PretendardVariable.subset.0.woff2",
  "/api/photos/photo-12345678-1234-1234-1234-123456789abc.jpg",
]) {
  test(`cached ${pathname} responds without waiting for pending network`, async () => {
    let networkCalls = 0;
    let timeout;
    try {
      const response = await Promise.race([
        run({
          fetchImpl: () => {
            networkCalls += 1;
            return new Promise(() => {});
          },
          cache: { match: async () => new Response("cached asset") },
          request: new Request(`https://menu.test${pathname}`),
        }),
        new Promise((resolve) => {
          timeout = setTimeout(() => resolve(null), 100);
        }),
      ]);
      assert.ok(response, "cached content must not wait for the network");
      assert.equal(await response.text(), "cached asset");
      assert.equal(networkCalls, 0);
    } finally {
      clearTimeout(timeout);
    }
  });
}
test("asset cache access failure falls back to the network", async () => {
  const response = await run({
    fetchImpl: async () => new Response("network asset"),
    cacheOpen: async () => {
      throw new Error("CacheStorage unavailable");
    },
    request: new Request("https://menu.test/_next/static/chunks/menu-app-a1b2c3.js"),
  });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "network asset");
});
test("uncached immutable assets are downloaded and cached", async () => {
  const stored = [];
  const response = await run({
    fetchImpl: async () => new Response("new asset"),
    cache: {
      match: async () => undefined,
      put: async (request, value) => stored.push([request.url, await value.text()]),
    },
    request: new Request("https://menu.test/_next/static/chunks/menu-app-a1b2c3.js"),
  });
  assert.equal(await response.text(), "new asset");
  assert.deepEqual(stored, [["https://menu.test/_next/static/chunks/menu-app-a1b2c3.js", "new asset"]]);
});
for (const pathname of ["/api/menu", "/logo.png", "/manifest.webmanifest", "/unversioned.js", "/"]) {
  test(`${pathname} continues to prefer a successful network response over cache`, async () => {
    const request = pathname === "/"
      ? { url: "https://menu.test/", method: "GET", mode: "navigate" }
      : new Request(`https://menu.test${pathname}`);
    const response = await run({
      fetchImpl: async () => new Response("current response"),
      cache: {
        match: async () => new Response("old response"),
        put: async () => {},
      },
      request,
    });
    assert.equal(await response.text(), "current response");
    assert.equal(response.headers.get("X-Menu-Offline"), null);
  });
}
test("external assets are not intercepted", async () => {
  const response = await run({
    fetchImpl: async () => {
      throw new Error("must not intercept external assets");
    },
    cache: {},
    request: new Request("https://elsewhere.test/_next/static/chunks/menu-app-a1b2c3.js"),
  });
  assert.equal(response, undefined);
});
test("cache quota failure never replaces a successful current menu", async () => {
  const response = await run({
    fetchImpl: async () => Response.json({ revision: 9 }),
    cache: {
      put: async () => {
        throw new Error("QuotaExceededError");
      },
    },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Menu-Offline"), null);
  assert.equal((await response.json()).revision, 9);
});
test("offline menu explicitly marks cached data", async () => {
  const response = await run({
    fetchImpl: async () => {
      throw new Error("offline");
    },
    cache: { match: async () => Response.json({ revision: 3 }) },
  });
  assert.equal(response.headers.get("X-Menu-Offline"), "1");
  assert.equal((await response.json()).revision, 3);
});
test("no cache produces a retryable error", async () => {
  const response = await run({
    fetchImpl: async () => {
      throw new Error("offline");
    },
    cache: { match: async () => undefined },
  });
  assert.equal(response.status, 503);
});
test("writes never use the offline cache", async () => {
  const response = await run({
    fetchImpl: async () => {
      throw new Error("must not intercept");
    },
    cache: {},
    request: new Request("https://menu.test/api/menu", { method: "PUT", body: "{}" }),
  });
  assert.equal(response, undefined);
});
