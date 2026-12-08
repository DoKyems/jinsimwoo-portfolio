import test from 'node:test';
import assert from 'node:assert/strict';
import { newShift } from '../../domain/assignments/rotation.mjs';
import { finishShift, resetShift } from '../../domain/attendance/workday.mjs';
import { addRosterUsers } from '../../domain/attendance/workforce.mjs';
const manager = { id: 'manager', name: '관리', role: 'manager' };
function fixture() {
  const s = {
    shift: newShift(1000000),
    archives: [],
    users: [manager],
    sessions: [{ userId: 'manager', hash: 'session' }],
    subscriptions: [{ id: 'phone' }],
    accountAudit: [{ action: '가입' }],
    notices: [{ id: 'old-alert' }],
    outbox: [{ id: 'old-push' }],
  };
  Object.assign(s.shift, {
    running: true,
    intervalMinutes: 45,
    nextAt: 3700000,
    employees: [
      {
        id: 'a',
        name: '민주',
        attendance: 'present',
        fixedTable: 1,
        blockedTables: [],
      },
      {
        id: 'b',
        name: '지민',
        attendance: 'present',
        fixedTable: null,
        blockedTables: [2],
      },
    ],
    assignments: { 1: ['a'] },
    waiting: ['b'],
    round: 1,
  });
  s.shift.tables[0] = { id: 1, active: true, capacity: 1 };
  return s;
}
test('근무 마무리는 종료 시각까지 기록하고 명단·출근·테이블·대기·타이머를 함께 초기화한다', () => {
  const s = fixture(),
    id = s.shift.id;
  finishShift(s, manager, id, 1600000);
  assert.notEqual(s.shift.id, id);
  assert.deepEqual(s.shift.employees, []);
  assert.deepEqual(s.shift.assignments, {});
  assert.deepEqual(s.shift.waiting, []);
  assert.deepEqual(s.shift.statistics, {});
  assert.ok(s.shift.tables.every((t) => !t.active && t.capacity === 0));
  assert.equal(s.shift.running, false);
  assert.equal(s.shift.nextAt, null);
  assert.equal(s.shift.remainingMs, null);
  assert.equal(s.shift.round, 0);
  assert.equal(s.shift.intervalMinutes, 45);
  assert.equal(s.archives[0].statistics.a.work, 10);
  assert.equal(s.archives[0].statistics.b.rest, 10);
  assert.equal(s.archives[0].completedAt, 1600000);
  assert.equal(s.archives[0].running, false);
  assert.equal(s.archives[0].nextAt, null);
  assert.deepEqual(s.notices, []);
  assert.deepEqual(s.outbox, []);
});
test('마무리 후 계정·로그인·기기 알림·계정 변경 기록은 유지한다', () => {
  const s = fixture(),
    kept = ['users', 'sessions', 'subscriptions', 'accountAudit'];
  const before = Object.fromEntries(kept.map((k) => [k, JSON.stringify(s[k])]));
  finishShift(s, manager, s.shift.id, 1600000);
  for (const key of kept) assert.equal(JSON.stringify(s[key]), before[key]);
});
test('동일 직원을 다음 영업에 다시 추가해도 지난 고정·불가 예외는 복원하지 않는다', () => {
  const s = fixture();
  s.users.push(
    { id: 'account-a', name: '민주', role: 'employee' },
    { id: 'account-b', name: '지민', role: 'employee' },
  );
  s.shift.employees[0].userId = 'account-a';
  s.shift.employees[1].userId = 'account-b';
  finishShift(s, manager, s.shift.id, 1600000);
  addRosterUsers(s, manager, ['account-a', 'account-b'], s.shift.id, 1700000);
  for (const employee of s.shift.employees) {
    assert.equal(employee.fixedTable, null);
    assert.deepEqual(employee.blockedTables, []);
    assert.equal(employee.attendance, 'pending');
  }
  assert.equal(s.archives[0].employees[0].fixedTable, 1);
  assert.deepEqual(s.archives[0].employees[1].blockedTables, [2]);
});
test('다른 기기에서 이전 근무 마무리를 다시 요청해도 새 명단은 지워지지 않는다', () => {
  const s = fixture(),
    oldId = s.shift.id;
  finishShift(s, manager, oldId, 1600000);
  s.shift.employees.push({ id: 'new', name: '새직원' });
  const before = JSON.stringify(s);
  assert.throws(() => finishShift(s, manager, oldId, 1700000));
  assert.equal(JSON.stringify(s), before);
});
test('일반 직원은 마무리할 수 없고 근무 확인 없이 초기화할 수 없다', () => {
  const s = fixture(),
    before = JSON.stringify(s);
  assert.throws(() => finishShift(s, { role: 'employee' }, s.shift.id));
  assert.throws(() => finishShift(s, manager, undefined));
  assert.equal(JSON.stringify(s), before);
});
test('다음 날짜를 준비해도 교체 간격을 유지하고 비어 있는 근무를 기록으로 쌓지 않는다', () => {
  const s = fixture();
  finishShift(s, manager, s.shift.id, 1600000);
  finishShift(s, manager, s.shift.id, 1700000);
  assert.equal(s.archives.length, 1);
  resetShift(s, Date.parse('2026-09-10T12:00:00+09:00'));
  assert.equal(s.shift.date, '2026-09-10');
  assert.equal(s.shift.intervalMinutes, 45);
  assert.equal(s.archives.length, 1);
});
