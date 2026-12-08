import test from 'node:test';
import assert from 'node:assert/strict';
import { officeGateway } from './worker.mjs';
test('office gateway forwards root to office and preserves authenticated API requests', async () => {
  const origin = 'https://office.example.dev';
  await officeGateway(new Request(origin), async (url) => {
    assert.ok(url.endsWith('/office'));
    return new Response('ok');
  });
  const result = await officeGateway(
    new Request(origin + '/api/login?returnTo=office', {
      method: 'POST',
      headers: { Origin: origin, Cookie: 'jw_session=test' },
      body: 'username=test',
    }),
    async (url, options) => {
      assert.ok(url.endsWith('/api/login?returnTo=office'));
      assert.equal(options.headers.get('cookie'), 'jw_session=test');
      return new Response(null, {
        status: 303,
        headers: {
          location: '/office',
          'set-cookie': 'jw_session=updated; HttpOnly; Path=/; SameSite=Lax',
        },
      });
    },
  );
  assert.equal(result.headers.get('location'), origin + '/');
  assert.ok(result.headers.get('set-cookie').includes('HttpOnly'));
});
test('office gateway rejects foreign-origin writes', async () => {
  const response = await officeGateway(
    new Request('https://office.example.dev/api/login', {
      method: 'POST',
      headers: { Origin: 'https://evil.invalid' },
      body: 'x',
    }),
    () => {
      throw Error('must not forward');
    },
  );
  assert.equal(response.status, 403);
});
