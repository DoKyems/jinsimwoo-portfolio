import test from 'node:test';
import assert from 'node:assert/strict';
import { createStateReader, nextClockDelay } from '../../domain/storage/state-reader.mjs';

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
test('poll, visibility and push refresh share one in-flight request', async () => {
  const pending = deferred(),
    applied = [];
  let calls = 0,
    finished = 0;
  const reader = createStateReader({
    read: () => {
      calls++;
      return pending.promise;
    },
    apply: (value) => applied.push(value),
    failed: assert.fail,
    settled: () => finished++,
  });
  const first = reader.refresh();
  assert.equal(reader.refresh(), first);
  assert.equal(reader.refresh(), first);
  pending.resolve('latest');
  await first;
  assert.equal(calls, 1);
  assert.deepEqual(applied, ['latest']);
  assert.equal(finished, 1);
});
test('a late read cannot overwrite a completed edit or logout even if abort is ignored', async () => {
  const old = deferred(),
    fresh = deferred(),
    applied = [],
    errors = [];
  let calls = 0,
    oldSignal;
  const reader = createStateReader({
    read: (signal) => {
      if (!calls++) {
        oldSignal = signal;
        return old.promise;
      }
      return fresh.promise;
    },
    apply: (value) => applied.push(value),
    failed: (error) => errors.push(error),
    settled() {},
  });
  const beforeEdit = reader.refresh();
  reader.cancel();
  assert.equal(oldSignal.aborted, true);
  const afterEdit = reader.refresh();
  fresh.resolve('edited');
  await afterEdit;
  old.resolve('obsolete');
  await beforeEdit;
  assert.deepEqual(applied, ['edited']);
  assert.deepEqual(errors, []);
});
test('failed reads can retry and cancelled failures do not mark the app offline', async () => {
  const pending = deferred(),
    errors = [];
  let calls = 0;
  const reader = createStateReader({
    read: () =>
      calls++ ? Promise.reject(new Error('offline')) : pending.promise,
    apply: assert.fail,
    failed: (e) => errors.push(e.message),
    settled() {},
  });
  const first = reader.refresh();
  reader.cancel();
  pending.reject(new Error('cancelled'));
  await first;
  await reader.refresh();
  await reader.refresh();
  assert.deepEqual(errors, ['offline', 'offline']);
});

test('Wi-Fi 요청이 abort를 무시해도 20초 후 해제하고 다음 연결로 동기화한다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stuck = deferred(),
    applied = [],
    errors = [];
  let calls = 0,
    finished = 0;
  const reader = createStateReader({
    read: () =>
      calls++ ? Promise.resolve('restored reservations') : stuck.promise,
    apply: (value) => applied.push(value),
    failed: (error) => errors.push(error),
    settled: () => finished++,
  });
  const first = reader.refresh();
  t.mock.timers.tick(20000);
  await first;
  assert.equal(errors.length, 1);
  assert.equal(finished, 1);
  await reader.refresh();
  stuck.resolve('stale reservations');
  await Promise.resolve();
  assert.deepEqual(applied, ['restored reservations']);
  assert.equal(finished, 2);
});

test('재연결·로그아웃은 응답이 영원히 없는 이전 요청도 즉시 정리한다', async () => {
  const applied = [];
  let calls = 0;
  const reader = createStateReader({
    read: () => (calls++ ? Promise.resolve('fresh') : new Promise(() => {})),
    apply: (value) => applied.push(value),
    failed: assert.fail,
    settled() {},
  });
  const hanging = reader.refresh();
  reader.cancel();
  await hanging;
  await reader.refresh();
  assert.deepEqual(applied, ['fresh']);
});
test('the clock wakes precisely for the next pending time, otherwise once per minute', () => {
  const now = 120000;
  assert.equal(nextClockDelay([], now), 60000);
  assert.equal(
    nextClockDelay([{ status: 'draft', at: now + 1234 }], now),
    1234,
  );
  assert.equal(
    nextClockDelay(
      [
        { status: 'applied', at: now + 1234 },
        { status: 'due', at: now - 1 },
      ],
      now,
    ),
    60000,
  );
  assert.equal(
    nextClockDelay([{ status: 'draft', at: now + 60000 }], now + 59999),
    1,
  );
});

test('rendering across a deadline or resuming late updates the clock immediately', () => {
  const columns = [{ status: 'draft', at: 121000 }];
  assert.equal(nextClockDelay(columns, 120000, 120500), 500);
  assert.equal(nextClockDelay(columns, 120000, 121500), 1);
  assert.equal(nextClockDelay([], 120000, 240001), 1);
});
