import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newShift,
  setTable,
  moveEmployee,
  assignedTable,
  setAttendance,
  newcomerWarnings,
} from '../../domain/assignments/rotation.mjs';
import { personalView } from '../../domain/assignments/personal-view.mjs';
import {
  isManager,
  requireOwner,
  setRole,
  assignableRoles,
} from '../../domain/accounts/access.mjs';
import { migrateRoles } from '../../domain/storage/store-migrations.mjs';
import {
  describeChange,
  notificationDraft,
  notifyChange,
  notifyOwnerActivity,
} from '../../domain/notifications/change-notifications.mjs';
import { relevantNotice } from '../../domain/notifications/notifications.mjs';
const owner = { id: 'owner', name: '손CEO', role: 'owner' };
const developer = { id: 'dev', name: '개발', role: 'developer' };
const manager = { id: 'manager', name: '관리', role: 'manager' };
function fixture() {
  const shift = newShift(1000000);
  shift.employees = ['newcomer', 'newcomer', 'employee', 'employee'].map(
    (role, i) => ({
      id: 'e' + i,
      userId: 'u' + i,
      name: '직원' + i,
      role,
      attendance: 'present',
      fixedTable: null,
      blockedTables: [],
    }),
  );
  setTable(shift, 1, { active: true, capacity: 2 });
  setTable(shift, 2, { active: true, capacity: 2 });
  shift.running = true;
  shift.assignments = { 1: ['e0', 'e2'], 2: ['e1', 'e3'] };
  shift.round = 1;
  return shift;
}
test('개발자는 손CEO와 동일한 관리 기능, 관리자는 신입·직원 등급만 지정', () => {
  for (const actor of [owner, developer]) {
    assert.ok(isManager(actor));
    requireOwner(actor);
    const target = { id: 'u', role: 'employee' };
    setRole(actor, target, 'manager');
    assert.equal(target.role, 'manager');
    setRole(actor, target, 'developer');
  }
  const target = { id: 'u', role: 'newcomer' };
  setRole(manager, target, 'employee');
  setRole(manager, target, 'newcomer');
  assert.throws(() => setRole(manager, target, 'manager'));
  assert.throws(() => setRole(manager, developer, 'employee'));
  assert.throws(() => setRole(target, target, 'developer'));
  assert.deepEqual(assignableRoles(developer, owner), []);
  assert.throws(() => requireOwner(manager));
});
test('기존 초대를 한 번만 반영하며 동명이인의 역할은 유지한다', () => {
  const invited = { id: 'demo-invited', name: '가온', role: 'employee', managerInvited: true };
  const other = { id: 'demo-other', name: '가온', role: 'employee' };
  const store = { users: [invited, other], adminHash: 'old' };
  migrateRoles(store);
  assert.equal(invited.role, 'manager');
  assert.equal(other.role, 'employee');
  assert.equal(store.adminHash, '');
  assert.equal(invited.managerInvited, undefined);
  invited.role = 'employee';
  migrateRoles(store);
  assert.equal(invited.role, 'employee');
});

test('일반 직원 응답은 본인 현재 위치만 포함하며 기록·다른 테이블을 노출하지 않는다', () => {
  const shift = fixture();
  shift.events = [{ name: '숨긴 이름' }];
  shift.secret = '비공개';
  shift.plannedRounds = {};
  const store = {
    shift,
    users: shift.employees.map((e) => ({
      id: e.userId,
      name: e.name,
      role: e.role,
    })),
  };
  for (const role of ['newcomer', 'employee']) {
    const user = { ...store.users[0], role };
    const result = personalView(store, user, null);
    const text = JSON.stringify(result);
    for (const other of shift.employees.slice(1)) {
      assert.ok(!text.includes(other.name));
      assert.ok(!text.includes('"' + other.id + '"'));
    }
    assert.ok(!text.includes('숨긴 이름'));
    assert.ok(!text.includes('비공개'));
    assert.deepEqual(result.shift.tables, []);
    assert.equal(result.shift.employees.length, 1);
    for (const plan of [result.shift])
      assert.deepEqual(
        [...Object.values(plan.assignments).flat(), ...plan.waiting],
        ['e0'],
      );
  }
});
function notificationStore() {
  const shift = fixture();
  shift.employees.push({
    id: 'm',
    userId: manager.id,
    name: manager.name,
    role: 'manager',
    attendance: 'present',
    fixedTable: null,
    blockedTables: [],
  });
  shift.waiting.push('m');
  return {
    shift,
    users: [
      owner,
      developer,
      manager,
      ...shift.employees
        .filter((e) => e.id !== 'm')
        .map((e) => ({ id: e.userId, name: e.name, role: e.role })),
    ],
    notices: [],
    outbox: [],
    sessions: [],
    subscriptions: [],
  };
}
test('수동 변경은 알림 선택을 기다리고 선택한 직원과 출근 관리자에게만 발송', () => {
  const s = notificationStore(),
    before = structuredClone(s.shift);
  const id = s.shift.assignments[1][0];
  moveEmployee(s.shift, id, null, null, 1, 1100000);
  const change = describeChange(s, before, 'move', 1100000);
  const draft = notificationDraft(s, change);
  assert.deepEqual(draft.selectedEmployeeIds, [id]);
  assert.equal(s.notices.length, 0);
  notifyChange(
    s,
    developer,
    {
      assignmentId: draft.assignmentId,
      changeId: draft.changeId,
      managers: true,
      employeeIds: [id],
    },
    1100000,
  );
  assert.equal(s.notices.length, 2);
  assert.ok(
    s.notices.some((n) => n.kind === 'staff-assignment' && n.employeeId === id),
  );
  assert.deepEqual(
    s.notices.find((n) => n.kind === 'rotation-manager').userIds,
    [manager.id],
  );
  s.shift.employees.find((e) => e.id === 'm').attendance = 'left';
  assert.equal(
    relevantNotice(
      s,
      s.notices.find((n) => n.kind === 'rotation-manager'),
      manager.id,
    ),
    false,
  );
});
test('확정 배정 선택창은 가입된 출근 신입·직원 전체 선택, 손CEO 활동 알림은 별도 대상', () => {
  const s = notificationStore(),
    before = structuredClone(s.shift);
  s.shift.round++;
  const draft = notificationDraft(
    s,
    describeChange(s, before, 'schedule-apply', 1100000),
  );
  assert.equal(draft.selectedEmployeeIds.length, 4);
  assert.ok(!draft.selectedEmployeeIds.includes('m'));
  notifyOwnerActivity(s, '1번 테이블 활성화', 1100000);
  const n = s.notices[0];
  assert.deepEqual(n.userIds, [owner.id]);
  assert.ok(relevantNotice(s, n, owner.id));
  assert.equal(relevantNotice(s, n, developer.id), false);
  s.shift = newShift();
  assert.equal(relevantNotice(s, n, owner.id), false);
});

test('퇴근으로 자리가 비었을 때 전체 변경 알림에도 빠진 직원을 표시한다', () => {
  const s = notificationStore(),
    before = structuredClone(s.shift);
  const id = s.shift.assignments[1][0];
  setAttendance(s.shift, id, 'left', 1100000);
  const draft = notificationDraft(
    s,
    describeChange(s, before, 'attendance', 1100000),
  );
  notifyChange(
    s,
    manager,
    {
      assignmentId: draft.assignmentId,
      changeId: draft.changeId,
      managers: true,
      employeeIds: [],
    },
    1100000,
  );
  assert.ok(
    s.notices
      .find((n) => n.kind === 'rotation-manager')
      .changes.some((c) => c.employeeId === id && c.from === 1),
  );
});
