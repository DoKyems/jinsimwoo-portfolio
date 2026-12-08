import test from 'node:test';
import assert from 'node:assert/strict';
import { transactStore } from '../../domain/storage/store-transactions.mjs';
import { screenPayload } from '../../domain/storage/state-fingerprint.mjs';
import { applyPushResults } from '../../domain/notifications/push-results.mjs';
function database(initial) {
  let payload = JSON.stringify(initial),
    revision = 0,
    writes = 0;
  return {
    read: async () => ({
      persisted: payload,
      revision,
      value: JSON.parse(payload),
    }),
    write: async (expected, next) => {
      writes++;
      if (expected !== revision) return false;
      payload = next;
      revision++;
      return true;
    },
    inspect: () => ({ value: JSON.parse(payload), revision, writes }),
  };
}
test('idle queue checks do not rewrite the customer directory or increase revision', async () => {
  const db = database({
    customers: Array.from({ length: 2606 }, (_, i) => ({
      id: i,
      name: 'fixture' + i,
    })),
    outbox: [],
  });
  for (let i = 0; i < 30; i++)
    await transactStore(db.read, db.write, (s) => {
      s.outbox = s.outbox.filter((j) => !j.sent);
      return [];
    });
  assert.equal(db.inspect().writes, 0);
  assert.equal(db.inspect().value.customers.length, 2606);
});
test('concurrent writes retry without losing either change', async () => {
  const db = database({ a: 0, b: 0 });
  await Promise.all(
    ['a', 'b'].map((key) =>
      transactStore(db.read, db.write, (s) => {
        s[key]++;
      }),
    ),
  );
  assert.deepEqual(db.inspect().value, { a: 1, b: 1 });
  assert.equal(db.inspect().revision, 2);
});
test('read-time migrations are persisted even when mutation itself is a no-op', async () => {
  const db = database({ a: 1 });
  await transactStore(
    async () => {
      const row = await db.read();
      row.value.migrated = true;
      return row;
    },
    db.write,
    () => {},
  );
  assert.equal(db.inspect().value.migrated, true);
  assert.equal(db.inspect().writes, 1);
});
test('rejected mutations and exhausted conflicts never report success', async () => {
  const db = database({ a: 0 });
  await assert.rejects(
    transactStore(db.read, db.write, () => {
      throw Error('denied');
    }),
    /denied/,
  );
  assert.equal(db.inspect().writes, 0);
  let attempts = 0;
  await assert.rejects(
    transactStore(
      db.read,
      async () => {
        attempts++;
        return false;
      },
      (s) => s.a++,
    ),
    /다른 기기/,
  );
  assert.equal(attempts, 8);
});
test('heartbeat changes match, but permissions, notices, health and reservations invalidate the screen', () => {
  const base = {
    now: 100,
    revision: 1,
    schedulerSeenAt: 95,
    user: { id: 'a', role: 'manager' },
    schedulerHealthy: true,
    notifications: [{ id: '1' }],
    reservations: [],
  };
  assert.equal(
    screenPayload(base),
    screenPayload({ ...base, now: 200, revision: 2, schedulerSeenAt: 195 }),
  );
  for (const change of [
    { user: { id: 'b', role: 'employee' } },
    { notifications: [] },
    { schedulerHealthy: false },
    { reservations: [{ id: 'new' }] },
    { workDate: '2026-09-22' },
  ])
    assert.notEqual(screenPayload(base), screenPayload({ ...base, ...change }));
});
test('batch push completion retains retries, preserves new claims and removes only expired subscriptions', () => {
  const job = (id, attempts = 1) => ({ id, attempts, leaseUntil: 10 });
  const s = {
    outbox: [job('sent'), job('failed'), job('expired'), job('reclaimed', 2)],
    subscriptions: [{ id: 'ok' }, { id: 'gone' }],
    pushError: null,
  };
  applyPushResults(s, [
    { ...job('sent'), status: 'sent' },
    { ...job('failed'), status: 'failed' },
    { ...job('expired'), status: 'expired', subscriptionId: 'gone' },
    { ...job('reclaimed'), status: 'sent' },
  ]);
  assert.deepEqual(
    s.outbox.map((j) => j.id),
    ['failed', 'reclaimed'],
  );
  assert.deepEqual(s.subscriptions, [{ id: 'ok' }]);
  assert.ok(s.pushError);
  applyPushResults(s, [{ ...job('failed'), status: 'sent' }]);
  assert.equal(s.pushError, null);
});
