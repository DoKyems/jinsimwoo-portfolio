import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isManager,
  isMaster,
  isWorkforceMember,
  setRole,
  assignableRoles,
} from '../../domain/accounts/access.mjs';
import { newShift, eligible, assignmentId } from '../../domain/assignments/rotation.mjs';
import {
  addRosterUsers,
  linkWorkforce,
  markAttendance,
  workHistory,
} from '../../domain/attendance/workforce.mjs';
import {
  saveCalendarDay,
  calendarSnapshot,
  syncWorkCalendar,
} from '../../domain/calendar/work-calendar.mjs';
import {
  addScheduleColumn,
  setScheduleCell,
  reviewSchedule,
  scheduleSnapshot,
} from '../../domain/assignments/manual-schedule.mjs';
import {
  managerRecipients,
  staffRecipients,
} from '../../domain/notifications/notifications.mjs';

const now = Date.parse('2026-09-14T18:00:00+09:00');
const owner = { id: 'owner', role: 'owner', name: '사장' };
const male = { id: 'male', role: 'male_staff', name: '남직원' };
function store() {
  return {
    users: [
      owner,
      male,
      { id: 'dev', role: 'developer', name: '개발' },
      { id: 'staff', role: 'employee', name: '직원' },
      { id: 'manager', role: 'manager', name: '관리' },
    ].map((u) => ({ ...u })),
    shift: newShift(now),
    archives: [],
    sessions: [],
    subscriptions: [],
    notices: [],
    outbox: [],
    workCalendar: { days: {}, closedDates: {} },
  };
}
test('남직원은 관리자 권한만 갖고 마스터 등급을 지정할 수 없다', () => {
  assert.ok(isManager(male));
  assert.ok(!isMaster(male));
  assert.ok(!isManager({ ...male, disabled: true }));
  assert.deepEqual(assignableRoles(male, { id: 'e', role: 'employee' }), [
    'newcomer',
    'employee',
  ]);
  assert.deepEqual(assignableRoles(male, { id: 'm', role: 'manager' }), []);
  const target = { id: 'e', role: 'employee' };
  setRole(owner, target, 'male_staff');
  assert.equal(target.role, 'male_staff');
  assert.throws(() => setRole(male, target, 'developer'));
});
test('세 제외 등급은 ID·이름 입력·출근·배정으로 우회 등록할 수 없다', () => {
  const s = store();
  for (const id of ['owner', 'male', 'dev']) {
    const u = s.users.find((u) => u.id === id);
    assert.equal(isWorkforceMember(u), false);
    assert.throws(() => addRosterUsers(s, male, [id], s.shift.id, now));
    if (id !== 'male')
      assert.throws(() =>
        saveCalendarDay(
          s,
          male,
          { date: s.shift.date, revision: 0, userIds: [id], guests: [] },
          now,
        ),
      );
    if (id !== 'male')
      assert.throws(() =>
        saveCalendarDay(
          s,
          male,
          {
            date: s.shift.date,
            revision: 0,
            userIds: [],
            guests: [
              { id: crypto.randomUUID(), name: u.name, role: 'employee' },
            ],
          },
          now,
        ),
      );
    s.shift.employees.push({ ...u, userId: id, attendance: 'pending' });
    assert.throws(() => markAttendance(s, male, id, 'present', now));
  }
  const column = addScheduleColumn(
    s.shift,
    male,
    { id: 'column-123', at: now },
    now,
  );
  assert.throws(() =>
    setScheduleCell(s.shift, male, {
      columnId: column.id,
      employeeId: 'male',
      timeRevision: 1,
      cellVersion: 0,
      value: 1,
    }),
  );
  s.shift.employees.forEach((e) => (e.attendance = 'present'));
  assert.equal(eligible(s.shift).length, 0);
});
test('등급 변경은 현재 명단·배정·미래 계획을 정리하고 과거 출근 기록을 보존한다', () => {
  const s = store();
  saveCalendarDay(
    s,
    owner,
    {
      date: s.shift.date,
      revision: 0,
      userIds: ['staff', 'manager'],
      guests: [],
    },
    now,
  );
  saveCalendarDay(
    s,
    owner,
    { date: '2026-09-15', revision: 0, userIds: ['staff'], guests: [] },
    now,
  );
  const row = s.shift.employees.find((e) => e.userId === 'staff');
  markAttendance(s, owner, row.id, 'present', now);
  const column = addScheduleColumn(
    s.shift,
    owner,
    { id: 'column-456', at: now },
    now,
  );
  setScheduleCell(s.shift, owner, {
    columnId: column.id,
    employeeId: row.id,
    timeRevision: column.timeRevision,
    cellVersion: 0,
    value: 1,
  });
  s.shift.assignments = { 1: [row.id] };
  s.shift.running = true;
  s.shift.waiting = [row.id];
  const beforeId = assignmentId(s.shift),
    beforeKey = reviewSchedule(s.shift, column, now).reviewKey;
  setRole(
    owner,
    s.users.find((u) => u.id === 'staff'),
    'male_staff',
  );
  linkWorkforce(s, now + 60000);
  assert.ok(!s.shift.employees.some((e) => e.id === row.id));
  assert.deepEqual(s.shift.assignments[1], []);
  assert.deepEqual(s.shift.waiting, []);
  assert.equal(column.entries[row.id], undefined);
  assert.notEqual(assignmentId(s.shift), beforeId);
  assert.notEqual(reviewSchedule(s.shift, column, now).reviewKey, beforeKey);
  assert.equal(s.workCalendar.days['2026-09-15'].entries.length, 1);
  assert.equal(
    s.shift.removedEmployees[0].attendanceEntries[0].outSource,
    'workforce-excluded',
  );
  assert.equal(s.shift.statistics[row.id].work, 1);
  assert.equal(
    workHistory(s).staff[0].attendanceEvents.at(-1).kind,
    '근무 대상 제외',
  );
  const normalized = JSON.stringify(s);
  linkWorkforce(s, now + 120000);
  assert.equal(JSON.stringify(s), normalized);
  setRole(
    owner,
    s.users.find((u) => u.id === 'staff'),
    'employee',
  );
  syncWorkCalendar(s, now + 120000);
  assert.ok(!s.shift.employees.some((e) => e.userId === 'staff'));
});
test('레거시 달력은 모든 조회자에게 제외 등급을 숨기며 직원·출근 관리자 알림은 유지한다', () => {
  const s = store();
  s.workCalendar.days['2026-09-13'] = {
    revision: 1,
    entries: s.users.map((u) => ({ id: u.id, userId: u.id })),
  };
  for (const actor of s.users) {
    const snapshot = calendarSnapshot(s, actor, 'all');
    assert.deepEqual(
      snapshot.days['2026-09-13'].entries.map((e) => e.userId),
      ['male', 'staff', 'manager'],
    );
  }
  addRosterUsers(s, male, ['staff', 'manager'], s.shift.id, now);
  s.shift.employees.forEach((e) =>
    markAttendance(s, male, e.id, 'present', now),
  );
  assert.deepEqual(
    managerRecipients(s).map((u) => u.id),
    ['manager'],
  );
  assert.deepEqual(
    staffRecipients(s).map((u) => u.userId),
    ['staff'],
  );
  assert.equal(scheduleSnapshot(s, male, now).automatic, true);
  assert.equal(
    scheduleSnapshot(
      s,
      s.users.find((u) => u.id === 'manager'),
      now,
    ).automatic,
    true,
  );
});
test('미가입 명단이 제외 등급의 계정에 연결되면 ID를 통한 재배정도 막는다', () => {
  const s = store();
  saveCalendarDay(
    s,
    owner,
    {
      date: s.shift.date,
      revision: 0,
      userIds: [],
      guests: [{ id: 'guest-support-1', name: '신규지원', role: 'employee' }],
    },
    now,
  );
  const id = s.shift.employees[0].id;
  s.users.push({ id: 'new-support', role: 'developer', name: '신규지원' });
  linkWorkforce(s, now);
  assert.equal(s.shift.employees.length, 0);
  assert.equal(s.workCalendar.days[s.shift.date].entries.length, 0);
  const column = addScheduleColumn(
    s.shift,
    owner,
    { id: 'column-support', at: now },
    now,
  );
  assert.throws(() =>
    setScheduleCell(s.shift, owner, {
      columnId: column.id,
      employeeId: id,
      value: 1,
      timeRevision: column.timeRevision,
      cellVersion: 0,
    }),
  );
});
