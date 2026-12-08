import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPushResults } from '../../domain/notifications/push-results.mjs';

test('푸시 응답 코드는 기록하되 고객 정보·기기 주소는 기록하지 않는다', () => {
  const job = {
    id: 'private-customer-id',
    subscriptionId: 'sub',
    kind: 'reservation-manager',
    attempts: 1,
    leaseUntil: 10,
    body: 'private-customer',
  };
  const store = {
    users: [{ id: 'manager', role: 'manager' }],
    subscriptions: [
      { id: 'sub', userId: 'manager', data: { endpoint: 'secret-endpoint' } },
    ],
    outbox: [job],
  };
  applyPushResults(store, [{ ...job, status: 'failed', httpStatus: 403 }], 100);
  assert.deepEqual(store.pushDeliveries, [
    {
      at: 100,
      kind: 'reservation-manager',
      role: 'manager',
      status: 'failed',
      httpStatus: 403,
      attempt: 1,
    },
  ]);
  assert.doesNotMatch(JSON.stringify(store.pushDeliveries), /private-|secret-/);
  assert.equal(store.outbox.length, 1);
  // A late result for a superseded lease must not create a misleading record.
  applyPushResults(
    store,
    [{ ...job, leaseUntil: 9, status: 'sent', httpStatus: 201 }],
    101,
  );
  assert.equal(store.pushDeliveries.length, 1);
  applyPushResults(store, [{ ...job, status: 'sent', httpStatus: 201 }], 102);
  assert.equal(store.pushDeliveries.at(-1).status, 'sent');
  assert.equal(store.outbox.length, 0);
});
