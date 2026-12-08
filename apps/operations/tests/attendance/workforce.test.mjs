import test from 'node:test';
import assert from 'node:assert/strict';
import { newShift, setTable } from '../../domain/assignments/rotation.mjs';
import {
  addRosterUsers,
  linkWorkforce,
  markAttendance,
  removeRosterEmployee,
  rosterUser,
  workHistory,
} from '../../domain/attendance/workforce.mjs';
import { updateOwnProfile } from '../../domain/accounts/accounts.mjs';
import { staffRecipients } from '../../domain/notifications/notifications.mjs';
import { finishShift } from '../../domain/attendance/workday.mjs';

const owner = { id: 'o', name: '사장', role: 'owner', createdAt: 10 };
const manager = { id: 'm', name: '관리', role: 'manager', createdAt: 10 };
const employee = {
  id: 'u',
  name: '민주',
  role: 'employee',
  createdAt: 10,
  passwordHash: 'never expose',
  phone: '01012345678',
};
const makeStore = () => ({
  users: structuredClone([owner, manager, employee]),
  shift: newShift(1000),
  archives: [],
  subscriptions: [],
  sessions: [],
  notices: [],
  outbox: [],
  accountAudit: [],
});
const add = (s) => addRosterUsers(s, manager, ['u'], s.shift.id, 2000);

test('가입 고유 ID로 추가하며 중복 요청과 같은 배열의 중복을 합치고 미출근으로 둔다', () => {
  const s = makeStore();
  addRosterUsers(s, manager, ['u', 'u', 'm'], s.shift.id, 2000);
  add(s);
  assert.equal(s.shift.employees.length, 2);
  assert.equal(s.shift.employees[0].userId, 'u');
  assert.equal(s.shift.employees[0].attendance, 'pending');
  assert.equal(s.shift.waiting.length, 0);
  assert.equal(s.shift.employees[0].addedBy, 'm');
});

test('일반 직원·비활성·없는 계정·이전 근무 요청은 명단을 바꾸지 못한다', () => {
  const s = makeStore(),
    before = JSON.stringify(s);
  for (const [actor, ids, shiftId] of [
    [employee, ['u'], s.shift.id],
    [manager, ['u', 'missing'], s.shift.id],
    [manager, ['u'], 'old'],
    [manager, ['u'], undefined],
    [manager, [], s.shift.id],
  ])
    assert.throws(() => addRosterUsers(s, actor, ids, shiftId));
  assert.equal(JSON.stringify(s), before);
  s.users[2].disabled = true;
  assert.throws(() => add(s));
  assert.equal(s.shift.employees.length, 0);
});

test('기존 명단은 배정 ID를 보존해 연결하고 해당 근무 이후 가입된 동명이인에게 이력을 연결하지 않는다', () => {
  const s = makeStore();
  s.shift.employees = [{ id: 'legacy', name: '민주', attendance: 'pending' }];
  s.shift.assignments = { 1: ['legacy'] };
  s.archives = [
    { id: 'old', completedAt: 5, employees: [{ id: 'old-e', name: '민주' }] },
  ];
  linkWorkforce(s);
  add(s);
  assert.equal(s.shift.employees.length, 1);
  assert.equal(s.shift.employees[0].id, 'legacy');
  assert.equal(s.shift.employees[0].userId, 'u');
  assert.deepEqual(s.shift.assignments, { 1: ['legacy'] });
  assert.equal(s.archives[0].employees[0].userId, undefined);
});

test('이미 연결된 고유 ID는 같은 이름의 다른 계정으로 바뀌지 않는다', () => {
  const users = [{ id: 'new', name: '민주' }];
  assert.equal(rosterUser(users, { userId: 'deleted', name: '민주' }), null);
  assert.equal(
    rosterUser([...users, { id: 'other', name: '민주' }], { name: '민주' }),
    null,
  );
});

test('등록 정원은 미출근을 포함한 총 명단으로 검사한다', () => {
  const s = makeStore();
  s.shift.employees = Array.from({ length: 100 }, (_, i) => ({
    id: String(i),
    name: '가상' + i,
    attendance: 'pending',
  }));
  assert.throws(() => add(s));
  assert.equal(s.shift.employees.length, 100);
});

test('출근·퇴근은 중복 체크하지 않고 누적 구간과 처리자를 기록한다', () => {
  const s = makeStore();
  add(s);
  const id = s.shift.employees[0].id;
  markAttendance(s, manager, id, 'present', 3000);
  markAttendance(s, owner, id, 'present', 4000);
  markAttendance(s, manager, id, 'left', 63000);
  markAttendance(s, manager, id, 'present', 90000);
  assert.equal(s.shift.employees[0].attendanceEntries.length, 2);
  assert.deepEqual(s.shift.employees[0].attendanceEntries[0], {
    inAt: 3000,
    inBy: 'm',
    inByName: '관리',
    outAt: 63000,
    outBy: 'm',
    outByName: '관리',
    outSource: 'attendance',
  });
  finishShift(s, owner, s.shift.id, 150000);
  const records = workHistory(s).u;
  assert.equal(records[0].inAt, 3000);
  assert.equal(records[0].outAt, 150000);
  assert.equal(records[0].attendanceMinutes, 2);
  assert.equal(records[0].attendanceEvents[1].kind, '퇴근 처리');
  assert.equal(records[0].attendanceEvents.at(-1).kind, '근무 마무리');
  assert.equal(records[0].attendanceEvents.at(-1).by, '사장');
  assert.equal(s.archives[0].employees[0].attendanceEntries[1].outBy, 'o');
});

test('출근 중 제외는 거부하고 퇴근 후 제외·재추가해도 동일 직원의 근무 기록을 보존한다', () => {
  const s = makeStore();
  add(s);
  const id = s.shift.employees[0].id;
  markAttendance(s, manager, id, 'present', 3000);
  assert.throws(() => removeRosterEmployee(s, owner, id));
  markAttendance(s, manager, id, 'left', 63000);
  s.shift.statistics[id] = { work: 9, rest: 2 };
  removeRosterEmployee(s, owner, id);
  assert.equal(s.shift.employees.length, 0);
  assert.equal(workHistory(s).u[0].removed, true);
  add(s);
  assert.equal(s.shift.employees[0].id, id);
  assert.equal(s.shift.employees[0].attendance, 'pending');
  assert.equal(s.shift.employees[0].attendanceEntries.length, 1);
  assert.equal(workHistory(s).u.length, 1);
  assert.equal(s.shift.statistics[id].work, 9);
});

test('미출근 명단 제외는 출근 기록을 만들지 않는다', () => {
  const s = makeStore();
  add(s);
  removeRosterEmployee(s, manager, s.shift.employees[0].id);
  assert.equal(s.shift.removedEmployees.length, 0);
  assert.equal(workHistory(s).u, undefined);
});

test('제외한 직원의 출근 기록도 마무리 후 관리 기록에서 유지한다', () => {
  const s = makeStore();
  add(s);
  const id = s.shift.employees[0].id;
  markAttendance(s, manager, id, 'present', 3000);
  markAttendance(s, manager, id, 'left', 63000);
  removeRosterEmployee(s, manager, id);
  finishShift(s, owner, s.shift.id, 65000);
  assert.equal(s.archives.length, 1);
  assert.equal(workHistory(s).u[0].current, false);
  assert.equal(workHistory(s).u[0].worked, true);
  assert.equal(s.shift.employees.length, 0);
});

test('비활성 계정은 이름 입력이나 이미 선택된 명단에서도 출근할 수 없다', () => {
  const s = makeStore();
  add(s);
  s.users[2].disabled = true;
  assert.throws(() =>
    markAttendance(s, manager, s.shift.employees[0].id, 'present'),
  );
  assert.throws(() =>
    markAttendance(s, employee, s.shift.employees[0].id, 'left'),
  );
  assert.equal(s.shift.employees[0].attendance, 'pending');
});

test('이름 변경 후 현재·이전 근무와 개인 알림은 동일 계정에 연결된다', () => {
  const s = makeStore();
  add(s);
  let id = s.shift.employees[0].id;
  markAttendance(s, manager, id, 'present', 3000);
  setTable(s.shift, 1, { active: true, capacity: 1 });
  s.shift.assignments = { 1: [id] };
  s.shift.waiting = [];
  s.shift.running = true;
  s.shift.accountedAt = 3000;
  finishShift(s, owner, s.shift.id, 63000);
  add(s);
  id = s.shift.employees[0].id;
  markAttendance(s, manager, id, 'present', 64000);
  updateOwnProfile(
    s,
    s.users[2],
    { name: '민주A', phone: employee.phone, updatedAt: 0 },
    65000,
  );
  assert.equal(s.shift.employees[0].name, '민주A');
  assert.equal(s.archives[0].employees[0].name, '민주');
  assert.equal(workHistory(s).u.length, 2);
  assert.equal(staffRecipients(s)[0].userId, 'u');
  const json = JSON.stringify(workHistory(s));
  assert.ok(
    !json.includes(employee.phone) && !json.includes(employee.passwordHash),
  );
});
