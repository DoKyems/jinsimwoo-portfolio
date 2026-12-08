import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHash, pbkdf2Sync } from 'node:crypto';
import { recoveryOwner, resetOwnerPassword } from '../../domain/accounts/recovery.mjs';
const digest = (s) => createHash('sha256').update(s).digest('hex');
const hash = (s) => {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + pbkdf2Sync(s, salt, 100000, 32, 'sha256').toString('hex');
};
const fixture = () => {
  const token = randomBytes(32).toString('base64url'),
    old = hash('old-test-password');
  const store = {
    users: [
      { id: 'o', name: '사장', role: 'owner', passwordHash: old },
      { id: 'e', role: 'employee', passwordHash: hash('staff-password') },
    ],
    sessions: [{ userId: 'o' }, { userId: 'e' }],
    subscriptions: [
      { id: 'od', userId: 'o' },
      { id: 'ed', userId: 'e' },
    ],
    outbox: [{ subscriptionId: 'od' }, { subscriptionId: 'ed' }],
    shift: {
      employees: [{ id: 'a' }],
      assignments: { 1: ['a'] },
      nextAt: 1234,
    },
  };
  const configuration = JSON.stringify({
    ownerId: 'o',
    tokenHash: digest(token),
    passwordFingerprint: digest(old),
    expiresAt: Date.now() + 3600000,
  });
  return { store, token, configuration };
};
test('잘못된·만료된 복구 링크는 비밀번호와 매장 상태를 변경하지 않는다', () => {
  const { store, token, configuration } = fixture(),
    before = structuredClone(store),
    newHash = hash('new-test-password');
  for (const value of [
    '',
    token.slice(1),
    randomBytes(32).toString('base64url'),
  ])
    assert.throws(() =>
      resetOwnerPassword(store, configuration, value, newHash),
    );
  assert.throws(() =>
    resetOwnerPassword(
      store,
      configuration,
      token,
      newHash,
      Date.now() + 7200000,
    ),
  );
  assert.throws(() => resetOwnerPassword(store, '{', token, newHash));
  assert.deepEqual(store, before);
});
test('사장님 비밀번호만 변경하며 직원·배정은 보존하고 기존 사장님 세션은 해제', () => {
  const { store, token, configuration } = fixture(),
    shift = structuredClone(store.shift),
    employee = structuredClone(store.users[1]),
    newHash = hash('new-test-password');
  assert.equal(
    resetOwnerPassword(store, configuration, token, newHash).name,
    '사장',
  );
  assert.equal(store.users[0].passwordHash, newHash);
  assert.deepEqual(store.users[1], employee);
  assert.deepEqual(store.shift, shift);
  assert.deepEqual(store.sessions, [{ userId: 'e' }]);
  assert.deepEqual(store.subscriptions, [{ id: 'ed', userId: 'e' }]);
  assert.deepEqual(store.outbox, [{ subscriptionId: 'ed' }]);
});
test('복구 링크는 한 번만 사용할 수 있으며 비밀번호가 먼저 변경돼도 폐기', () => {
  const { store, token, configuration } = fixture();
  resetOwnerPassword(store, configuration, token, hash('new-test-password'));
  assert.throws(() =>
    resetOwnerPassword(store, configuration, token, hash('another-password')),
  );
  const other = fixture();
  other.store.users[0].passwordHash = hash('changed-elsewhere');
  assert.throws(() =>
    recoveryOwner(other.store, other.configuration, other.token),
  );
});
test('복구 링크의 사장님 계정 바인딩과 역할을 검사', () => {
  const { store, token, configuration } = fixture();
  store.users[0].role = 'employee';
  assert.throws(() => recoveryOwner(store, configuration, token));
  const other = fixture(),
    config = JSON.parse(other.configuration);
  config.ownerId = 'e';
  assert.throws(() =>
    recoveryOwner(other.store, JSON.stringify(config), other.token),
  );
});
