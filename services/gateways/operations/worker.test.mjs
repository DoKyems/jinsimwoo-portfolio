import test from 'node:test';
import assert from 'node:assert/strict';
import { appGateway, UPSTREAM } from './worker.mjs';
const origin = 'https://crew.example';
test('다른 사이트의 변경 요청은 서버로 전달하지 않는다', async () => {
  for (const bad of [undefined, 'https://evil.example']) {
    const r = await appGateway(
      new Request(origin + '/api/action', {
        method: 'POST',
        headers: bad ? { Origin: bad } : {},
        body: '{}',
      }),
      () => {
        throw Error('must not fetch');
      },
    );
    assert.equal(r.status, 403);
  }
});
test('무료 주소 로그인은 고정 서버만 사용하고 쿠키·응답을 유지', async () => {
  const r = await appGateway(
    new Request(origin + '/api/action?q=1', {
      method: 'POST',
      headers: {
        Origin: origin,
        'X-Forwarded-Host': 'evil.example',
        'Content-Type': 'application/json',
        Cookie: 'jw_session=test',
      },
      body: '{"type":"login"}',
    }),
    async (url, init) => {
      assert.equal(url, UPSTREAM + '/api/action?q=1');
      assert.equal(init.redirect, 'manual');
      assert.equal(init.headers.get('origin'), UPSTREAM);
      assert.equal(init.headers.get('cookie'), 'jw_session=test');
      assert.equal(init.headers.get('x-forwarded-host'), null);
      assert.equal(await new Response(init.body).text(), '{"type":"login"}');
      return new Response('{}', {
        headers: {
          'Set-Cookie':
            'jw_session=test; Secure; HttpOnly; SameSite=Lax; Path=/',
        },
      });
    },
  );
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /HttpOnly/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});
test('정적 경로·쿼리·내부 이동은 새 주소를 유지하며 외부 URL은 프록시하지 않는다', async () => {
  const r = await appGateway(
    new Request(origin + '//external.invalid/logo.png?v=2'),
    async (url) => {
      assert.equal(new URL(url).origin, UPSTREAM);
      assert.equal(new URL(url).pathname, '//external.invalid/logo.png');
      return new Response(null, {
        status: 302,
        headers: { Location: UPSTREAM + '/login?next=/' },
      });
    },
  );
  assert.equal(r.headers.get('location'), origin + '/login?next=/');
});
