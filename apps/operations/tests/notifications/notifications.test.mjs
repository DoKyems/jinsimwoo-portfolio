import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newShift,
  assignmentId,
  setAttendance,
  moveEmployee,
} from '../../domain/assignments/rotation.mjs';
import {
  enqueueRotation,
  notifyStaff,
  relevantNotice,
  staffRecipients,
  activeSubscriptions,
  addNotice,
} from '../../domain/notifications/notifications.mjs';
test('잠시 연결이 끊겨도 예약 알림을 2분 만에 폐기하지 않는다', () => {
  const store = base(),
    now = Date.now();
  addNotice(
    store,
    { id: 'reservation', kind: 'reservation-manager', at: now, userIds: ['m'] },
    now,
  );
  addNotice(
    store,
    { id: 'rotation', kind: 'rotation-manager', at: now, userIds: ['m'] },
    now,
  );
  addNotice(
    store,
    { id: 'new', kind: 'test', at: now + 180000, userIds: [] },
    now + 180000,
  );
  assert.deepEqual(
    store.outbox.map((job) => job.noticeId),
    ['reservation'],
  );
});
const base = () => {
  const now = Date.now(),
    shift = newShift(now);
  const users = [
    { id: 'o', name: '사장', role: 'owner' },
    { id: 'm', name: '관리', role: 'manager' },
    { id: 'e', name: '김민수', role: 'employee' },
    { id: 'l', name: '이지각', role: 'employee' },
  ];
  shift.employees = [
    {
      id: 'p',
      name: '김민수',
      attendance: 'present',
      fixedTable: null,
      blockedTables: [],
    },
    {
      id: 'late',
      name: '이지각',
      attendance: 'pending',
      fixedTable: null,
      blockedTables: [],
    },
    {
      id: 'manager-shift',
      userId: 'm',
      name: '관리',
      attendance: 'present',
      fixedTable: null,
      blockedTables: [],
    },
  ];
  shift.assignments = { 1: ['p'] };
  shift.tables[0] = { id: 1, active: true, capacity: 1 };
  shift.lastRotation = { id: 'round-1', at: now };
  return {
    users,
    shift,
    sessions: users.map((u) => ({
      userId: u.id,
      hash: u.id,
      expiresAt: now + 3600000,
    })),
    subscriptions: users.map((u) => ({
      id: u.id,
      userId: u.id,
      sessionHash: u.id,
      data: { endpoint: 'https://example.invalid/' + u.id },
    })),
    notices: [],
    outbox: [],
  };
};
test('교체 자동 알림은 출근한 관리자만, 사장님·직원 제외 및 중복 방지', () => {
  const s = base();
  enqueueRotation(s, s.shift.lastRotation);
  enqueueRotation(s, s.shift.lastRotation);
  assert.equal(s.notices.length, 1);
  assert.deepEqual(s.notices[0].userIds, ['m']);
  assert.deepEqual(
    s.outbox.map((j) => j.subscriptionId),
    ['m'],
  );
  assert.equal(relevantNotice(s, s.notices[0], 'o'), false);
  assert.equal(relevantNotice(s, s.notices[0], 'm'), true);
  s.users[1].role = 'employee';
  assert.equal(relevantNotice(s, s.notices[0], 'm'), false);
  assert.equal(activeSubscriptions(s, 'm').length, 1);
});
for (const attendance of ['pending', 'left', 'absent']) {
  test(`${attendance} 관리자는 앱 알림과 푸시 발송 대상에서 제외`, () => {
    const s = base();
    if (attendance === 'absent')
      s.shift.employees = s.shift.employees.filter((e) => e.userId !== 'm');
    else
      s.shift.employees.find((e) => e.userId === 'm').attendance = attendance;
    enqueueRotation(s, s.shift.lastRotation);
    assert.deepEqual(s.notices[0].userIds, []);
    assert.deepEqual(s.outbox, []);
    assert.equal(relevantNotice(s, s.notices[0], 'm'), false);
  });
}
test('출근한 관리자도 퇴근하면 대기 중인 푸시와 앱 알림을 더 이상 받지 않는다', () => {
  const s = base();
  enqueueRotation(s, s.shift.lastRotation);
  assert.equal(s.outbox.length, 1);
  setAttendance(s.shift, 'manager-shift', 'left');
  assert.equal(relevantNotice(s, s.notices[0], 'm'), false);
});
test('관리자 출근은 계정 ID로 연결하고 지각 출근 전 알림은 소급 발송하지 않는다', () => {
  const s = base();
  const manager = s.shift.employees.find((e) => e.userId === 'm');
  manager.name = '변경 전 이름';
  manager.attendance = 'pending';
  enqueueRotation(s, s.shift.lastRotation);
  setAttendance(s.shift, manager.id, 'present');
  assert.equal(relevantNotice(s, s.notices[0], 'm'), false);
  s.shift.lastRotation = { id: 'round-2', at: Date.now() };
  enqueueRotation(s, s.shift.lastRotation);
  assert.deepEqual(s.notices[1].userIds, ['m']);
  assert.equal(relevantNotice(s, s.notices[1], 'm'), true);
  s.users.find((u) => u.id === 'm').disabled = true;
  assert.equal(relevantNotice(s, s.notices[1], 'm'), false);
});
test('직원 알림은 출근 확인·선택한 직원만, 여러 관리자 중복 발송 방지', () => {
  const s = base(),
    actor = s.users[1],
    key = assignmentId(s.shift);
  assert.deepEqual(
    staffRecipients(s).map((r) => r.employeeId),
    ['p'],
  );
  assert.throws(() => notifyStaff(s, actor, ['late'], key), /출근/);
  assert.throws(() => notifyStaff(s, s.users[2], ['p'], key));
  assert.deepEqual(notifyStaff(s, actor, ['p'], key), {
    sent: 1,
    devices: 1,
    skipped: 0,
  });
  assert.equal(s.notices[0].body, '1번 테이블로 이동하세요.');
  assert.deepEqual(notifyStaff(s, s.users[0], ['p'], key), {
    sent: 0,
    devices: 0,
    skipped: 1,
  });
  assert.deepEqual(
    s.outbox.map((j) => j.subscriptionId),
    ['e'],
  );
});
test('발송 대기 중 퇴근·배정 변경 시 이전 직원 알림을 폐기', () => {
  const s = base(),
    key = assignmentId(s.shift);
  notifyStaff(s, s.users[1], ['p'], key);
  assert.equal(relevantNotice(s, s.notices[0], 'e'), true);
  moveEmployee(s.shift, 'p', null, null, 1);
  assert.equal(relevantNotice(s, s.notices[0], 'e'), false);
  assert.throws(() => notifyStaff(s, s.users[1], ['p'], key), /배정이 변경/);
  notifyStaff(s, s.users[1], ['p'], assignmentId(s.shift));
  assert.equal(s.notices.at(-1).body, '대기 테이블로 이동하세요.');
  setAttendance(s.shift, 'p', 'left');
  assert.equal(relevantNotice(s, s.notices.at(-1), 'e'), false);
});
test('만료·타인 세션 기기는 제외하고 앱 내 알림은 저장', () => {
  const s = base();
  s.sessions.find((x) => x.userId === 'e').expiresAt = 0;
  assert.equal(activeSubscriptions(s, 'e').length, 0);
  s.subscriptions.find((x) => x.userId === 'e').sessionHash = 'm';
  assert.equal(activeSubscriptions(s, 'e').length, 0);
  assert.deepEqual(notifyStaff(s, s.users[1], ['p'], assignmentId(s.shift)), {
    sent: 1,
    devices: 0,
    skipped: 0,
  });
  assert.equal(s.outbox.length, 0);
  assert.equal(relevantNotice(s, s.notices[0], 'e'), true);
});
test('지난 회차의 관리자 안내는 새 회차에서 노출하지 않는다', () => {
  const s = base();
  enqueueRotation(s, s.shift.lastRotation);
  s.shift.lastRotation = { id: 'round-2', at: Date.now() };
  assert.equal(relevantNotice(s, s.notices[0], 'm'), false);
  enqueueRotation(s, s.shift.lastRotation);
  assert.equal(relevantNotice(s, s.notices[1], 'm'), true);
});

test('관리자에게 전체 이동 내역을 전달하고 직원 개인 알림과 분리한다', () => {
  const s = base();
  s.shift.employees[1].attendance = 'present';
  const rotation = {
    ...s.shift.lastRotation,
    before: { 1: ['p'] },
    after: { 2: ['p'], 1: ['late'] },
  };
  s.shift.assignments = rotation.after;
  s.shift.lastRotation = rotation;
  enqueueRotation(s, rotation);
  const managerNotice = s.notices[0];
  assert.deepEqual(managerNotice.changes, [
    { employeeId: 'p', name: '김민수', from: 1, to: 2 },
    { employeeId: 'late', name: '이지각', from: null, to: 1 },
  ]);
  assert.match(managerNotice.body, /김민수 1번 → 2번/);
  assert.match(managerNotice.body, /이지각 대기 → 1번/);
  assert.equal(s.notices.filter((n) => relevantNotice(s, n, 'e')).length, 0);
  assert.equal(s.notices.filter((n) => relevantNotice(s, n, 'l')).length, 0);
  notifyStaff(s, s.users[1], ['p', 'late'], assignmentId(s.shift));
  for (const [userId, destination, otherDestination] of [
    ['e', '2번', '1번'],
    ['l', '1번', '2번'],
  ]) {
    const personal = s.notices.filter((n) => relevantNotice(s, n, userId));
    assert.equal(personal.length, 1);
    assert.match(personal[0].body, new RegExp(destination));
    assert.ok(!personal[0].body.includes(otherDestination));
    assert.equal(personal[0].changes, undefined);
    assert.deepEqual(personal[0].userIds, [userId]);
  }
});

test('수동 교체는 정지 상태에서도 관리자에게 알리고 이전 배정 알림은 폐기한다', () => {
  const s = base();
  enqueueRotation(s, s.shift.lastRotation);
  const before = structuredClone(s.shift.assignments);
  moveEmployee(s.shift, 'p', null, null, 1);
  const event = {
    id: `move:${assignmentId(s.shift)}`,
    manual: true,
    at: Date.now(),
    before,
    after: s.shift.assignments,
  };
  enqueueRotation(s, event);
  enqueueRotation(s, event);
  const notices = s.notices.filter((n) => relevantNotice(s, n, 'm'));
  assert.equal(notices.length, 1);
  assert.equal(notices[0].changes[0].to, null);
  assert.match(notices[0].body, /1번 → 대기/);
  assert.equal(s.notices.length, 2);
});

test('출근한 관리자와 사장님은 개인 알림 선택 대상에서 제외한다', () => {
  const s = base();
  s.shift.employees.push(
    ...s.users
      .slice(0, 2)
      .map((u) => ({ id: u.id, name: u.name, attendance: 'present' })),
  );
  assert.deepEqual(
    staffRecipients(s).map((r) => r.employeeId),
    ['p'],
  );
  assert.throws(
    () => notifyStaff(s, s.users[0], ['m'], assignmentId(s.shift)),
    /출근 상태/,
  );
  notifyStaff(s, s.users[0], ['p'], assignmentId(s.shift));
  s.users.find((u) => u.id === 'e').role = 'manager';
  assert.equal(relevantNotice(s, s.notices[0], 'e'), false);
});

test('이미 지난 중간 회차는 안내하지 않고 긴 전체 내역도 푸시 크기를 제한한다', () => {
  const s = base();
  enqueueRotation(s, { id: 'older', at: Date.now() });
  assert.equal(s.notices.length, 0);
  s.shift.employees = Array.from({ length: 100 }, (_, i) => ({
    id: `p${i}`,
    name: '김'.repeat(30) + i,
    attendance: 'present',
  }));
  s.shift.employees[0].userId = 'm';
  const ids = s.shift.employees.map((e) => e.id);
  const rotation = {
    ...s.shift.lastRotation,
    before: { 1: ids },
    after: { 2: ids },
  };
  enqueueRotation(s, rotation);
  assert.equal(s.notices[0].changes.length, 100);
  assert.ok(Buffer.byteLength(s.outbox[0].body) < 2000);
  assert.match(s.notices[0].body, /전체 내역은 앱에서 확인/);
});
