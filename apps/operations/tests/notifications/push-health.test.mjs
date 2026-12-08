import test from 'node:test';
import assert from 'node:assert/strict';
import { pushHealth } from '../../domain/notifications/push-health.mjs';
test('예약 알림 진단은 만료된 기기를 구분하고 비밀·고객정보를 노출하지 않는다', () => {
  const store = {
    users: [{ id: 'manager', role: 'manager', name: 'private-name' }],
    subscriptions: [
      {
        userId: 'manager',
        sessionHash: 'old',
        data: { endpoint: 'secret-endpoint' },
      },
    ],
    sessions: [
      { userId: 'manager', hash: 'old', expiresAt: 10 },
      { userId: 'manager', hash: 'new', expiresAt: 100 },
    ],
    notices: [
      {
        kind: 'reservation-manager',
        at: 15,
        userIds: ['manager'],
        body: 'private-customer',
      },
    ],
    outbox: [],
    schedulerSeenAt: 0,
    pushError: null,
  };
  const health = pushHealth(store, 20);
  assert.equal(health.roles[0].withRegisteredDevice, 1);
  assert.equal(health.roles[0].withActiveDevice, 0);
  assert.equal(health.recentReservationNotices[0].recipients, 1);
  assert.doesNotMatch(JSON.stringify(health), /private-|secret-|sessionHash/);
});
