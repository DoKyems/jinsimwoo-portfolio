import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(
  new URL('../../public/sw.js', import.meta.url),
  'utf8',
);
function worker({
  cacheFails = false,
  clientsFail = false,
  showFails = false,
} = {}) {
  const handlers = {},
    entries = new Map(),
    shown = [];
  const cache = {
    match: async (key) => entries.get(key.url)?.clone(),
    put: async (key, value) => entries.set(key.url, value),
    keys: async () => [...entries.keys()].map((url) => new Request(url)),
    delete: async (key) => entries.delete(key.url),
  };
  runInNewContext(source, {
    URL,
    Request,
    Response,
    Date,
    caches: {
      open: async () => {
        if (cacheFails) throw Error('CacheStorage unavailable');
        return cache;
      },
    },
    self: {
      location: { origin: 'https://app.example' },
      addEventListener: (name, handler) => {
        handlers[name] = handler;
      },
      clients: {
        matchAll: async () => {
          if (clientsFail) throw Error('Window unavailable');
          return [];
        },
      },
      registration: {
        showNotification: async (title, options) => {
          if (showFails) {
            showFails = false;
            throw Error('Display failed');
          }
          shown.push({ title, ...options });
        },
      },
    },
  });
  return {
    shown,
    push: async (id = 'reservation:1', data = {}) => {
      let pending;
      handlers.push({
        data: {
          json: () => ({
            eventId: id,
            at: Date.now(),
            kind: 'reservation-manager',
            title: '예약 등록',
            body: '예약 안내',
            ...data,
          }),
        },
        waitUntil: (promise) => {
          pending = promise;
        },
      });
      await pending;
    },
  };
}

test('기기 임시 저장소 오류가 있어도 예약 푸시를 표시한다', async () => {
  const app = worker({ cacheFails: true });
  await app.push();
  assert.equal(app.shown.length, 1);
});
test('푸시 서버에서 늦게 전달된 예약도 지정된 만료 시각까지 표시한다', async () => {
  const app = worker(),
    at = Date.now() - 180000;
  await app.push('reservation:late', { at, expiresAt: at + 86400000 });
  assert.equal(app.shown.length, 1);
  await app.push('reservation:expired', { at, expiresAt: at + 120000 });
  await app.push('rotation:legacy', { at, kind: 'rotation-manager' });
  assert.equal(app.shown.length, 1);
});
test('열린 앱 창을 찾지 못해도 시스템 알림은 표시한다', async () => {
  const app = worker({ clientsFail: true });
  await app.push();
  assert.equal(app.shown.length, 1);
});
test('표시 실패한 푸시는 읽음 처리하지 않아 재시도할 수 있다', async () => {
  const app = worker({ showFails: true });
  await assert.rejects(app.push(), /Display failed/);
  await app.push();
  assert.equal(app.shown.length, 1);
  await app.push();
  assert.equal(app.shown.length, 1);
  await app.push('reservation:2');
  assert.equal(app.shown.length, 2);
});
