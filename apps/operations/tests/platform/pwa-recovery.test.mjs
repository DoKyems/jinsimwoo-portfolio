import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(
  new URL('../../public/sw.js', import.meta.url),
  'utf8',
);
function worker({
  caches,
  fetch = async () => {
    throw Error('offline');
  },
}) {
  const handlers = {};
  const context = {
    caches,
    fetch,
    Response,
    Request,
    URL,
    self: {
      location: { origin: 'https://app.test' },
      addEventListener: (name, handler) => {
        handlers[name] = handler;
      },
      skipWaiting() {},
      clients: { claim: async () => {} },
    },
  };
  vm.runInNewContext(source, context);
  return handlers;
}
function navigate(handlers, path = '/', mode = 'navigate') {
  let result;
  handlers.fetch({
    request: { url: 'https://app.test' + path, method: 'GET', mode },
    respondWith: (response) => {
      result = response;
    },
  });
  return result;
}

test('아이콘 하나를 못 받아도 설치와 오프라인 화면 저장을 계속한다', async () => {
  const stored = [];
  const handlers = worker({
    caches: {
      open: async () => ({
        add: async (url) => {
          if (url.includes('512')) throw Error('download failed');
          stored.push(url);
        },
      }),
    },
  });
  let complete;
  handlers.install({
    waitUntil: (promise) => {
      complete = promise;
    },
  });
  await complete;
  assert.ok(stored.includes('/offline.html'));
  assert.ok(stored.includes('/icon-192.png'));
});

test('기기 저장공간을 사용할 수 없어도 설치 이벤트가 실패하지 않는다', async () => {
  const handlers = worker({
    caches: {
      open: async () => {
        throw Error('storage unavailable');
      },
    },
  });
  let complete;
  handlers.install({
    waitUntil: (promise) => {
      complete = promise;
    },
  });
  await complete;
});

test('오프라인 파일이 삭제되거나 캐시가 막혀도 유효한 복구 화면을 반환한다', async () => {
  for (const match of [
    async () => undefined,
    async () => {
      throw Error('cache unavailable');
    },
  ]) {
    const response = await navigate(worker({ caches: { match } }));
    assert.ok(response instanceof Response);
    assert.equal(response.status, 503);
    assert.match(await response.text(), /다시 열기/);
  }
});

test('오프라인 캐시가 있으면 사용하고 연결되면 서버의 최신 페이지를 사용한다', async () => {
  const cached = new Response('offline page');
  const caches = { match: async () => cached };
  assert.equal(await navigate(worker({ caches })), cached);
  const latest = new Response('latest app');
  assert.equal(
    await navigate(worker({ caches, fetch: async () => latest })),
    latest,
  );
});

test('직원·예약 API는 오프라인 캐시나 복구 HTML로 대체하지 않는다', () => {
  const handlers = worker({ caches: {} });
  assert.equal(navigate(handlers, '/api/state'), undefined);
});

test('기존 앱 캐시만 정리하고 다른 저장소는 유지한다', async () => {
  const removed = [];
  const handlers = worker({
    caches: {
      keys: async () => [
        'jinsimwoo-shell-v2',
        'jinsimwoo-shell-v3',
        'jinsimwoo-shell-v4',
        'jinsimwoo-shell-v5',
        'jinsimwoo-shell-v6',
        'unrelated',
      ],
      delete: async (key) => {
        removed.push(key);
      },
    },
  });
  let complete;
  handlers.activate({
    waitUntil: (promise) => {
      complete = promise;
    },
  });
  await complete;
  assert.deepEqual(removed, [
    'jinsimwoo-shell-v2',
    'jinsimwoo-shell-v3',
    'jinsimwoo-shell-v4',
    'jinsimwoo-shell-v5',
  ]);
});
