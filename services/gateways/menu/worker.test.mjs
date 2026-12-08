import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { menuGateway, UPSTREAM } from './worker.mjs';

const origin = 'https://menu.example';

test('cross-site and missing-origin changes are rejected before forwarding', async () => {
  for (const bad of [undefined, 'https://other.example', 'null']) {
    const response = await menuGateway(new Request(origin + '/api/menu', {
      method: 'PUT', headers: bad ? { Origin: bad } : {}, body: '{}',
    }), () => assert.fail('Must not forward an invalid origin'));
    assert.equal(response.status, 403);
  }
});

test('menu saves preserve payload and request marker with the upstream origin', async () => {
  const payload = '{"revision":3,"categories":[],"items":[]}';
  const response = await menuGateway(new Request(origin + '/api/menu?q=1', {
    method: 'PUT',
    headers: {
      Origin: origin, 'Content-Type': 'application/json', 'X-Menu-Request': '1',
      'X-Forwarded-Host': 'other.example', 'OAI-Sites-Authorization': 'untrusted',
    },
    body: payload,
  }), async (url, init) => {
    assert.equal(url, UPSTREAM + '/api/menu?q=1');
    assert.equal(init.method, 'PUT');
    assert.equal(init.headers.get('origin'), UPSTREAM);
    assert.equal(init.headers.get('x-menu-request'), '1');
    assert.equal(init.headers.get('content-type'), 'application/json');
    assert.equal(init.headers.get('x-forwarded-host'), null);
    assert.equal(init.headers.get('oai-sites-authorization'), null);
    assert.equal(await new Response(init.body).text(), payload);
    return Response.json({ revision: 4 });
  });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { revision: 4 });
});

test('photo uploads stream unmodified bytes and content type', async () => {
  const bytes = new Uint8Array([255, 216, 255, 1, 2, 3]);
  const response = await menuGateway(new Request(origin + '/api/photos', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'image/jpeg', 'X-Menu-Request': '1' }, body: bytes,
  }), async (url, init) => {
    assert.equal(url, UPSTREAM + '/api/photos');
    assert.equal(init.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(new Uint8Array(await new Response(init.body).arrayBuffer()), bytes);
    return Response.json({ id: 'photo' });
  });
  assert.equal(response.status, 200);
});

test('photo reads preserve caching; menu and service worker stay fresh', async () => {
  for (const path of ['/api/photos/photo', '/api/menu', '/sw.js']) {
    const response = await menuGateway(new Request(origin + path), async () => new Response('data', {
      headers: { 'Cache-Control': 'public, max-age=31536000, immutable' },
    }));
    assert.equal(response.headers.get('cache-control'), path.startsWith('/api/photos/')
      ? 'public, max-age=31536000, immutable' : 'no-store');
  }
});

test('paths never change upstream and internal redirects retain the new address', async () => {
  const response = await menuGateway(new Request(origin + '//other.example/icon.png?v=2'), async (url, init) => {
    assert.equal(new URL(url).origin, UPSTREAM);
    assert.equal(new URL(url).pathname, '//other.example/icon.png');
    assert.equal(init.redirect, 'manual');
    return new Response(null, { status: 302, headers: { Location: UPSTREAM + '/?category=2#menu' } });
  });
  assert.equal(response.headers.get('location'), origin + '/?category=2#menu');
});

test('network failures return a readable retry response', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('network unavailable'); };
  try {
    const response = await worker.fetch(new Request(origin));
    assert.equal(response.status, 502);
    assert.match(await response.text(), /다시 열어/);
  } finally {
    globalThis.fetch = original;
  }
});
