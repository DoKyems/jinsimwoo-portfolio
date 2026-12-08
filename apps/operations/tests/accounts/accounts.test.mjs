import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhone,
  canEditAccount,
  canResetAccount,
  accountRecord,
  updateAccount,
  updateOwnProfile,
  setAccountDisabled,
  phoneRecoveryTarget,
  uniquePhone,
} from '../../domain/accounts/accounts.mjs';
const owner = { id: 'o', name: '사장', role: 'owner', phone: '01011111111' },
  manager = { id: 'm', name: '관리', role: 'manager', phone: '01022222222' },
  employee = {
    id: 'e',
    name: '민주',
    role: 'employee',
    phone: '01033333333',
    passwordHash: 'private',
    updatedAt: 10,
  };
function store() {
  return {
    users: structuredClone([owner, manager, employee]),
    shift: {
      employees: [{ id: 'roster-e', name: '민주', attendance: 'pending' }],
    },
    sessions: [{ userId: 'e' }, { userId: 'm' }],
    subscriptions: [{ id: 's', userId: 'e' }],
    outbox: [{ subscriptionId: 's' }],
    accountAudit: [],
  };
}
test('전화번호 공백·하이픈·국가번호를 동일한 번호로 정규화한다', () => {
  for (const value of [
    '010-1234-5678',
    '010 1234 5678',
    '+82 10 1234 5678',
    '0082 10 1234 5678',
  ])
    assert.equal(normalizePhone(value), '01012345678');
  for (const value of ['', null, '123', 'abc01012345678', '01012345678999'])
    assert.throws(() => normalizePhone(value));
  assert.equal(normalizePhone('', true), '');
});
test('관리자와 사장님만 직원 정보를 수정하고 관리자 계정은 사장님만 수정한다', () => {
  assert.ok(canEditAccount(manager, employee));
  assert.ok(canResetAccount(manager, employee));
  assert.ok(canEditAccount(owner, manager));
  assert.ok(canResetAccount(owner, manager));
  assert.ok(!canEditAccount(employee, employee));
  assert.ok(!canEditAccount(manager, manager));
  assert.ok(!canResetAccount(manager, owner));
  assert.ok(!canResetAccount(owner, owner));
  assert.ok(!canResetAccount(owner, { ...employee, disabled: true }));
  assert.ok(!canEditAccount({ ...manager, disabled: true }, employee));
});
test('직원 전화번호는 손CEO 계정 응답에만 포함한다', () => {
  const record = accountRecord(manager, employee);
  assert.equal(accountRecord(owner, employee).phone, employee.phone);
  for (const role of ['manager', 'male_staff', 'developer', 'employee', 'newcomer', 'tablet'])
    assert.ok(!('phone' in accountRecord({ ...manager, role }, employee)));
  assert.equal(record.passwordHash, undefined);
  assert.equal(record.canReset, true);
  assert.equal(accountRecord(manager, owner).canEdit, false);
});
test('이름과 전화번호가 모두 일치해야 복구 대상을 찾는다', () => {
  const s = store();
  assert.equal(phoneRecoveryTarget(s, ' 민주 ', '010-3333-3333').id, 'e');
  assert.throws(() => phoneRecoveryTarget(s, '관리', employee.phone));
  assert.throws(() => phoneRecoveryTarget(s, '민주', manager.phone));
  assert.throws(() => phoneRecoveryTarget(s, owner.name, owner.phone));
  s.users[2].disabled = true;
  assert.throws(() => phoneRecoveryTarget(s, employee.name, employee.phone));
  delete s.users[1].phone;
  assert.throws(() => phoneRecoveryTarget(s, manager.name, ''));
});
test('전화번호 중복을 거부하고 자신의 기존 번호는 유지할 수 있다', () => {
  const s = store();
  assert.throws(() => uniquePhone(s, employee.phone));
  uniquePhone(s, employee.phone, 'e');
});
test('이름 변경은 출근 명단의 동일 직원을 유지하며 비밀번호 등 요청하지 않은 필드를 수정하지 않는다', () => {
  const s = store();
  updateAccount(
    s,
    manager,
    {
      userId: 'e',
      name: '민주A',
      phone: '010-4444-4444',
      updatedAt: 10,
      role: 'owner',
      passwordHash: 'injected',
    },
    20,
  );
  assert.equal(s.users[2].name, '민주A');
  assert.equal(s.users[2].phone, employee.phone);
  assert.equal(s.users[2].role, 'employee');
  assert.equal(s.users[2].passwordHash, 'private');
  assert.equal(s.shift.employees[0].id, 'roster-e');
  assert.equal(s.shift.employees[0].name, '민주A');
  assert.equal(s.accountAudit.length, 1);
  assert.ok(!JSON.stringify(s.accountAudit).includes('0104444'));
  assert.throws(() =>
    updateAccount(s, manager, {
      userId: 'e',
      name: '민주B',
      phone: '',
      updatedAt: 10,
    }),
  );
});
test('이름 충돌이나 권한 없는 수정은 정보를 바꾸지 않는다', () => {
  const s = store();
  s.shift.employees.push({ id: 'other', name: '별도' });
  const before = JSON.stringify(s);
  assert.throws(() =>
    updateAccount(s, manager, {
      userId: 'e',
      name: '별도',
      phone: '',
      updatedAt: 10,
    }),
  );
  assert.throws(() =>
    updateAccount(s, employee, {
      userId: 'e',
      name: '해킹',
      phone: '',
      updatedAt: 10,
    }),
  );
  assert.equal(JSON.stringify(s), before);
});
test('출근 중 비활성화를 막고 퇴근 후 세션·푸시를 회수하며 기록은 보관한다', () => {
  const s = store();
  s.shift.employees[0].attendance = 'present';
  assert.throws(() =>
    setAccountDisabled(
      s,
      manager,
      { userId: 'e', disabled: true, updatedAt: 10 },
      20,
    ),
  );
  s.shift.employees[0].attendance = 'left';
  setAccountDisabled(
    s,
    manager,
    { userId: 'e', disabled: true, updatedAt: 10 },
    20,
  );
  assert.equal(s.users[2].disabled, true);
  assert.equal(s.users.length, 3);
  assert.deepEqual(s.sessions, [{ userId: 'm' }]);
  assert.equal(s.subscriptions.length, 0);
  assert.equal(s.outbox.length, 0);
  setAccountDisabled(
    s,
    manager,
    { userId: 'e', disabled: false, updatedAt: 20 },
    30,
  );
  assert.equal(s.users[2].disabled, false);
  assert.equal(s.accountAudit.length, 2);
});
test('직원 본인의 이름 변경은 현재 배정과 로그인을 유지하며 다른 계정을 변경하지 않는다', () => {
  const s = store(),
    user = s.users[2],
    sessions = structuredClone(s.sessions);
  s.shift.assignments = { 1: ['roster-e'] };
  updateOwnProfile(
    s,
    user,
    {
      userId: 'o',
      name: '민주A',
      phone: user.phone,
      updatedAt: 10,
      role: 'owner',
    },
    20,
  );
  assert.equal(user.name, '민주A');
  assert.equal(user.role, 'employee');
  assert.equal(s.users[0].name, '사장');
  assert.equal(s.shift.employees[0].name, '민주A');
  assert.deepEqual(s.shift.assignments, { 1: ['roster-e'] });
  assert.deepEqual(s.sessions, sessions);
  assert.equal(s.accountAudit[0].actorId, 'e');
});
test('본인 수정도 이름 중복·출근 명단 충돌·다른 기기의 오래된 수정은 거부한다', () => {
  const s = store(),
    user = s.users[2],
    before = JSON.stringify(s);
  assert.throws(() =>
    updateOwnProfile(s, user, {
      name: '관리',
      phone: user.phone,
      updatedAt: 10,
    }),
  );
  assert.throws(() =>
    updateOwnProfile(s, user, {
      name: '새이름',
      phone: user.phone,
      updatedAt: 9,
    }),
  );
  assert.equal(JSON.stringify(s), before);
  s.shift.employees = [];
  s.shift.employees.push({ id: 'other', name: '다른직원' });
  assert.throws(() =>
    updateOwnProfile(s, user, {
      name: '다른직원',
      phone: user.phone,
      updatedAt: 10,
    }),
  );
});
