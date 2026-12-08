import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newShift,
  assignedTable,
  setAttendance,
  setTable,
  recordTime,
} from '../../domain/assignments/rotation.mjs';
import {
  addScheduleColumn,
  editScheduleTime,
  removeScheduleColumn,
  setScheduleCell,
  reviewSchedule,
  applyLatestSchedule,
  assignCheckedInEmployee,
  scheduleSnapshot,
  migrateManualSchedule,
  latestAppliedColumnId,
  assignmentWarnings,
  editableScheduleCell,
  scheduleCellEditState,
  scheduleCellEditConflict,
} from '../../domain/assignments/manual-schedule.mjs';
import {
  syncAutomaticSchedule,
  needsAutomaticSchedule,
} from '../../domain/notifications/schedule-notifications.mjs';
import { relevantNotice } from '../../domain/notifications/notifications.mjs';
import {
  describeChange,
  notificationDraft,
  notifyChange,
} from '../../domain/notifications/change-notifications.mjs';
import { finishShift } from '../../domain/attendance/workday.mjs';
import { personalView } from '../../domain/assignments/personal-view.mjs';
const now = Date.now();
const manager = { id: 'manager', name: '관리', role: 'manager' },
  owner = { id: 'owner', name: '손CEO', role: 'owner' },
  developer = { id: 'developer', name: '개발', role: 'developer' };
function fixture() {
  const shift = newShift(now - 3600000);
  const users = [
    manager,
    owner,
    developer,
    { id: 'a', name: '민주', role: 'newcomer' },
    { id: 'b', name: '서하', role: 'newcomer' },
    { id: 'late', name: '다솜', role: 'employee' },
    { id: 'absent', name: '미출근관리', role: 'manager' },
  ].map((u) => ({ ...u }));
  shift.employees = users
    .filter((u) => !['owner', 'developer', 'absent'].includes(u.id))
    .map((u) => ({
      id: 'e-' + u.id,
      userId: u.id,
      name: u.name,
      role: u.role,
      attendance: u.id === 'late' ? 'pending' : 'present',
      fixedTable: null,
      blockedTables: [],
    }));
  shift.assignments = { 1: ['e-a'], 2: ['e-b'] };
  shift.waiting = ['e-manager'];
  shift.running = true;
  setTable(shift, 1, { active: true, capacity: 1 });
  setTable(shift, 2, { active: true, capacity: 1 });
  return {
    shift,
    users,
    sessions: [],
    subscriptions: [],
    notices: [],
    outbox: [],
    archives: [],
    reservations: [{ id: 'customer-booking' }],
  };
}
const add = (s, at = now, id = crypto.randomUUID()) =>
  addScheduleColumn(s.shift, manager, { at, id }, now);
const cell = (s, c, id, value, extras = {}) =>
  setScheduleCell(s.shift, manager, {
    columnId: c.id,
    employeeId: id,
    value,
    cellVersion: c.cellVersions[id] || 0,
    timeRevision: c.timeRevision,
    latestAppliedColumnId: latestAppliedColumnId(s.shift),
    attendance: s.shift.employees.find((e) => e.id === id)?.attendance,
    ...extras,
  });

const approve = (s, c, at = now) => applyLatestSchedule(s, at);

test('미래 배정은 대기하고 지정 시간이 되면 승인 없이 자동 반영한다', () => {
  const s = fixture(),
    c = add(s, now + 60000),
    before = structuredClone(s.shift.assignments);
  cell(s, c, 'e-a', 7);
  assert.equal(needsAutomaticSchedule(s, now), false);
  syncAutomaticSchedule(s, now);
  assert.deepEqual(s.shift.assignments, before);
  assert.equal(syncAutomaticSchedule(s, now + 60000).applied, true);
  assert.equal(assignedTable(s.shift, 'e-a'), 7);
  assert.equal(c.status, 'applied');
  assert.equal(c.appliedBy.name, '자동 반영');
});
test('여러 시간이 지나면 가장 최근 배정만 반영하고 이전 미적용 시간은 건너뛴다', () => {
  const s = fixture(),
    old = add(s, now - 60000),
    c = add(s),
    future = add(s, now + 60000);
  cell(s, old, 'e-a', 2);
  cell(s, c, 'e-a', 7);
  syncAutomaticSchedule(s, now);
  assert.equal(old.status, 'skipped');
  assert.equal(c.status, 'applied');
  assert.equal(future.status, 'draft');
  assert.equal(s.shift.round, 1);
  assert.equal(assignedTable(s.shift, 'e-a'), 7);
});
test('반복 실행과 두 기기 조회에서도 같은 시간은 한 번만 적용·알림한다', () => {
  const s = fixture(),
    c = add(s);
  cell(s, c, 'e-a', 3);
  syncAutomaticSchedule(s, now);
  const before = structuredClone(s);
  for (let i = 0; i < 3; i++)
    assert.equal(syncAutomaticSchedule(s, now + 1000).applied, false);
  assert.deepEqual(s, before);
});
test('관리자 출근·접속 없이 적용하고 일반 직원에게 알림을 자동 발송하지 않는다', () => {
  const s = fixture(),
    c = add(s);
  cell(s, c, 'e-a', 3);
  setAttendance(s.shift, 'e-manager', 'left', now);
  syncAutomaticSchedule(s, now);
  assert.equal(assignedTable(s.shift, 'e-a'), 3);
  assert.ok(s.notices.every((n) => n.userIds.length === 0));
  assert.equal(s.outbox.length, 0);
});
test('출근 인원이 없어도 시간은 처리하고 출근 시 최신 지정 위치에 반영한다', () => {
  const s = fixture(),
    c = add(s);
  cell(s, c, 'e-late', 4);
  for (const e of s.shift.employees)
    setAttendance(s.shift, e.id, 'pending', now);
  syncAutomaticSchedule(s, now);
  assert.equal(c.status, 'applied');
  assert.equal(Object.values(s.shift.assignments).flat().length, 0);
  setAttendance(s.shift, 'e-late', 'present', now + 1000);
  assignCheckedInEmployee(s.shift, owner, 'e-late', now + 1000);
  assert.equal(assignedTable(s.shift, 'e-late'), 4);
});
test('미출근·퇴근자는 제외하며 유지와 대기를 구분한다', () => {
  const s = fixture(),
    c = add(s);
  cell(s, c, 'e-late', 3);
  cell(s, c, 'e-b', 'wait');
  setAttendance(s.shift, 'e-manager', 'left', now);
  syncAutomaticSchedule(s, now);
  assert.equal(assignedTable(s.shift, 'e-a'), 1);
  assert.equal(assignedTable(s.shift, 'e-b'), null);
  assert.ok(!s.shift.waiting.includes('e-late'));
  assert.ok(!s.shift.waiting.includes('e-manager'));
});
test('뒤늦게 추가한 과거 시간은 최신 현재 배정을 되돌리지 않는다', () => {
  const s = fixture(),
    c = add(s);
  cell(s, c, 'e-a', 7);
  syncAutomaticSchedule(s, now);
  const old = add(s, now - 60000);
  cell(s, old, 'e-a', 2);
  syncAutomaticSchedule(s, now + 1000);
  assert.equal(old.status, 'skipped');
  assert.equal(assignedTable(s.shift, 'e-a'), 7);
  assert.equal(needsAutomaticSchedule(s, now + 1000), false);
});
test('비활성·정원·신입 중복은 경고하고 지정대로 적용한다', () => {
  const s = fixture(),
    c = add(s);
  s.shift.employees.find((e) => e.id === 'e-a').fixedTable = 1;
  s.shift.employees.find((e) => e.id === 'e-b').blockedTables = [7];
  cell(s, c, 'e-a', 7);
  cell(s, c, 'e-b', 7);
  const { warnings } = syncAutomaticSchedule(s, now);
  assert.ok(!warnings.some((w) => /고정|불가/.test(w)));
  for (const word of ['비활성', '설정 인원', '신입'])
    assert.ok(warnings.some((w) => w.includes(word)));
  assert.deepEqual(s.shift.assignments[7], ['e-a', 'e-b']);
});
test('자동 반영 알림은 출근 관리자만 수신하고 직원 발송 대상은 모두 선택된다', () => {
  const s = fixture(),
    c = add(s);
  cell(s, c, 'e-a', 7);
  syncAutomaticSchedule(s, now);
  assert.equal(s.notices.length, 1);
  assert.equal(s.notices[0].kind, 'rotation-manager');
  assert.deepEqual(s.notices[0].userIds, ['manager']);
  assert.ok(relevantNotice(s, s.notices[0], 'manager'));
  assert.equal(
    s.notices.some((n) => n.kind === 'staff-assignment'),
    false,
  );
  const draft = notificationDraft(s);
  assert.deepEqual(draft.selectedEmployeeIds, ['e-a', 'e-b']);
  notifyChange(
    s,
    manager,
    {
      assignmentId: draft.assignmentId,
      changeId: draft.changeId,
      employeeIds: ['e-a'],
      managers: false,
    },
    now,
  );
  assert.deepEqual(
    s.notices.find((n) => n.kind === 'staff-assignment').userIds,
    ['a'],
  );
  setAttendance(s.shift, 'e-manager', 'left', now);
  assert.equal(relevantNotice(s, s.notices[0], 'manager'), false);
});
test('이전 승인 알림과 이전 배정의 알림은 더 이상 표시하지 않는다', () => {
  const s = fixture(),
    c = add(s, now - 60000);
  syncAutomaticSchedule(s, now - 60000);
  const notice = s.notices[0];
  add(s);
  syncAutomaticSchedule(s, now);
  assert.equal(relevantNotice(s, notice, 'manager'), false);
  assert.equal(
    relevantNotice(
      s,
      {
        kind: 'schedule-due',
        userIds: ['manager'],
        shiftId: s.shift.id,
        columnId: c.id,
      },
      'manager',
    ),
    false,
  );
});
test('작성·시간 변경·삭제는 관리자 이상만 가능하고 직원 화면은 본인 정보만 제공한다', () => {
  const s = fixture(),
    c = add(s, now + 60000);
  cell(s, c, 'e-a', 3);
  cell(s, c, 'e-b', 7);
  for (const role of ['employee', 'newcomer']) {
    const actor = { ...s.users.find((u) => u.id === 'a'), role };
    assert.throws(
      () =>
        setScheduleCell(s.shift, actor, {
          columnId: c.id,
          employeeId: 'e-a',
          value: 1,
          cellVersion: 1,
          timeRevision: 1,
        }),
      /관리자/,
    );
    const text = JSON.stringify({
      ...personalView(s, actor, null),
      schedule: scheduleSnapshot(s, actor, now),
    });
    for (const word of ['서하', '다솜', 'reviewKey', 'earlierPendingIds'])
      assert.ok(!text.includes(word), word);
  }
  editScheduleTime(s.shift, owner, {
    columnId: c.id,
    revision: c.revision,
    at: now + 120000,
  });
  assert.throws(() => cell(s, c, 'e-a', 4, { timeRevision: 1 }), /시간이 변경/);
  removeScheduleColumn(s.shift, developer, {
    columnId: c.id,
    revision: c.revision,
  });
  assert.equal(s.shift.schedule.columns.length, 0);
});
test('동일 칸 충돌은 차단하고 다른 직원 칸은 보존한다', () => {
  const s = fixture(),
    c = add(s, now + 60000);
  cell(s, c, 'e-a', 3);
  cell(s, c, 'e-b', 4, { cellVersion: 0 });
  assert.throws(() => cell(s, c, 'e-a', 7, { cellVersion: 0 }), /다른 기기/);
  assert.equal(c.entries['e-a'], 3);
  assert.equal(c.entries['e-b'], 4);
  assert.throws(() => cell(s, c, 'e-a', 5));
  assert.throws(() => cell(s, c, 'missing', 1));
  assert.throws(() => add(s, NaN));
  assert.throws(() => add(s, c.at));
});
test('지연되어 자동 반영한 시간 전까지 기존 위치의 근무 시간은 유지한다', () => {
  const s = fixture(),
    c = add(s);
  cell(s, c, 'e-a', 'wait');
  syncAutomaticSchedule(s, now + 600000);
  assert.equal(s.shift.statistics['e-a'].work, 70);
  recordTime(s.shift, now + 1200000);
  assert.equal(s.shift.statistics['e-a'].rest, 10);
});
test('영업 종료 후 이전 시간표는 보관하고 예약은 유지한다', () => {
  const s = fixture(),
    c = add(s);
  syncAutomaticSchedule(s, now);
  finishShift(s, owner, s.shift.id, now + 600000);
  assert.equal(s.archives.length, 1);
  assert.equal(s.archives[0].schedule.columns[0].id, c.id);
  assert.equal(s.shift.schedule.columns.length, 0);
  assert.equal(s.reservations.length, 1);
});

test('과거 배정 기록을 수정해도 이후 배정·현재 위치·근무 통계·알림은 보존한다', () => {
  const s = fixture(),
    old = add(s, now - 60000);
  cell(s, old, 'e-a', 2);
  approve(s, old, now - 60000);
  const latest = add(s);
  cell(s, latest, 'e-a', 7);
  approve(s, latest);
  const future = add(s, now + 60000);
  cell(s, future, 'e-a', 9);
  const before = structuredClone(s);
  cell(s, old, 'e-a', 3, { columnStatus: 'applied' });
  assert.equal(old.appliedEntries['e-a'], 3);
  assert.equal(old.entries['e-a'], 2);
  assert.equal(old.status, 'applied');
  assert.equal(old.appliedAt, before.shift.schedule.columns[0].appliedAt);
  assert.deepEqual(old.appliedBy, before.shift.schedule.columns[0].appliedBy);
  for (const field of [
    'assignments',
    'waiting',
    'statistics',
    'round',
    'assignmentRevision',
    'lastRotation',
    'accountedAt',
  ])
    assert.deepEqual(s.shift[field], before.shift[field], field);
  assert.deepEqual(
    s.shift.schedule.columns.slice(1),
    before.shift.schedule.columns.slice(1),
  );
  assert.deepEqual(s.notices, before.notices);
  assert.deepEqual(s.outbox, before.outbox);
  assert.equal(describeChange(s, before.shift, 'schedule-cell'), null);
  assert.deepEqual(s.shift.events.slice(1), before.shift.events);
  const correction = s.shift.events[0];
  assert.equal(correction.type, 'schedule-record-correction');
  assert.equal(correction.employeeId, 'e-a');
  assert.equal(correction.before, 2);
  assert.equal(correction.after, 3);
  assert.equal(correction.by.id, manager.id);
  const own = scheduleSnapshot(
    s,
    s.users.find((u) => u.id === 'a'),
    now,
  );
  assert.deepEqual(own.columns[0].appliedEntries, { 'e-a': 3 });
});

test('지난 배정 기록은 관리자 이상만 수정할 수 있다', () => {
  const s = fixture(),
    c = add(s);
  approve(s, c);
  for (const actor of [
    manager,
    owner,
    developer,
    { id: 'male', name: '지원', role: 'male_staff' },
  ]) {
    setScheduleCell(s.shift, actor, {
      columnId: c.id,
      employeeId: 'e-a',
      value: c.appliedEntries['e-a'] === 1 ? 2 : 1,
      cellVersion: c.cellVersions['e-a'] || 0,
      timeRevision: c.timeRevision,
      columnStatus: 'applied',
      latestAppliedColumnId: c.id,
      attendance: 'present',
    });
  }
  for (const actor of [
    { ...manager, disabled: true },
    { ...manager, role: 'employee' },
    { ...manager, role: 'newcomer' },
  ]) {
    assert.throws(
      () =>
        setScheduleCell(s.shift, actor, {
          columnId: c.id,
          employeeId: 'e-a',
          value: 7,
          cellVersion: c.cellVersions['e-a'],
          timeRevision: c.timeRevision,
          columnStatus: 'applied',
        }),
      /관리자/,
    );
  }
});

test('승인 전에 열어 둔 칸은 과거 기록 수정으로 저장되지 않는다', () => {
  const s = fixture(),
    c = add(s);
  const version = c.cellVersions['e-a'] || 0;
  approve(s, c);
  for (const extras of [{}, { columnStatus: 'draft' }])
    assert.throws(
      () => cell(s, c, 'e-a', 3, { cellVersion: version, ...extras }),
      /상태가 변경/,
    );
  assert.equal(c.appliedEntries['e-a'], 1);
});

test('지난 배정의 동시 수정은 칸별로 검사하고 적용된 칸의 유지는 거부한다', () => {
  const s = fixture(),
    c = add(s);
  approve(s, c);
  cell(s, c, 'e-a', 3, { columnStatus: 'applied' });
  cell(s, c, 'e-b', 'wait', { columnStatus: 'applied', cellVersion: 0 });
  assert.equal(c.appliedEntries['e-a'], 3);
  assert.equal(c.appliedEntries['e-b'], 'wait');
  assert.throws(
    () => cell(s, c, 'e-a', 7, { columnStatus: 'applied', cellVersion: 0 }),
    /다른 기기/,
  );
  assert.throws(
    () => cell(s, c, 'e-a', 'keep', { columnStatus: 'applied' }),
    /테이블 번호 또는 대기/,
  );
  const before = structuredClone(s.shift);
  cell(s, c, 'e-a', 3, { columnStatus: 'applied' });
  assert.deepEqual(s.shift, before);
});

test('과거 칸을 편집하는 동안 다음 배정·퇴근 처리가 발생해도 해당 기록은 저장된다', () => {
  const s = fixture();
  const old = add(s, now - 120000);
  cell(s, old, 'e-a', 2);
  approve(s, old, now - 120000);
  const previous = add(s, now - 60000);
  approve(s, previous, now - 60000);
  const picked = scheduleCellEditState(s.shift, old.id, 'e-a');
  const latest = add(s);
  cell(s, latest, 'e-a', 7);
  approve(s, latest);
  setAttendance(s.shift, 'e-a', 'left', now + 1000);
  const before = structuredClone(s);
  assert.equal(scheduleCellEditConflict(s.shift, picked), null);
  setScheduleCell(s.shift, manager, { ...picked, value: 4 });
  assert.equal(old.appliedEntries['e-a'], 4);
  assert.equal(s.shift.events[0].currentChanged, false);
  for (const key of [
    'assignments',
    'waiting',
    'statistics',
    'assignmentRevision',
  ])
    assert.deepEqual(s.shift[key], before.shift[key], key);
  assert.deepEqual(
    s.shift.schedule.columns.slice(1),
    before.shift.schedule.columns.slice(1),
  );
  assert.deepEqual(s.notices, before.notices);
  assert.deepEqual(s.outbox, before.outbox);
});

test('현재 칸은 다음 배정 이후 새 내용을 불러와 과거 칸으로 수정할 수 있다', () => {
  const s = fixture();
  const old = add(s, now - 60000);
  approve(s, old, now - 60000);
  const picked = scheduleCellEditState(s.shift, old.id, 'e-a');
  const latest = add(s);
  cell(s, latest, 'e-a', 7);
  approve(s, latest);
  assert.match(scheduleCellEditConflict(s.shift, picked), /최신 배정/);
  const refreshed = scheduleCellEditState(s.shift, old.id, 'e-a');
  assert.equal(scheduleCellEditConflict(s.shift, refreshed), null);
  setScheduleCell(s.shift, manager, { ...refreshed, value: 4 });
  assert.equal(old.appliedEntries['e-a'], 4);
  assert.equal(assignedTable(s.shift, 'e-a'), 7);
});

test('건너뛴 과거 칸도 수정되며 현재 배정·다음 배정·알림은 바뀌지 않는다', () => {
  const s = fixture();
  const skipped = add(s, now - 60000);
  cell(s, skipped, 'e-a', 2);
  const latest = add(s);
  cell(s, latest, 'e-a', 7);
  syncAutomaticSchedule(s, now);
  const future = add(s, now + 60000);
  cell(s, future, 'e-a', 9);
  const before = structuredClone(s);
  const picked = scheduleCellEditState(s.shift, skipped.id, 'e-a');
  assert.equal(editableScheduleCell(skipped), true);
  assert.equal(picked.columnStatus, 'skipped');
  assert.equal(scheduleCellEditConflict(s.shift, picked), null);
  setScheduleCell(s.shift, manager, { ...picked, value: 4 });
  assert.equal(skipped.entries['e-a'], 4);
  assert.equal(skipped.status, 'skipped');
  assert.equal(skipped.appliedEntries, undefined);
  assert.equal(syncAutomaticSchedule(s, now + 1000).applied, false);
  for (const key of [
    'assignments',
    'waiting',
    'statistics',
    'assignmentRevision',
  ])
    assert.deepEqual(s.shift[key], before.shift[key], key);
  assert.deepEqual(
    s.shift.schedule.columns.slice(1),
    before.shift.schedule.columns.slice(1),
  );
  assert.deepEqual(s.notices, before.notices);
  assert.deepEqual(s.outbox, before.outbox);
  assert.equal(s.shift.events[0].type, 'schedule-plan-correction');
  assert.equal(s.shift.events[0].currentChanged, false);
  assert.match(scheduleCellEditConflict(s.shift, picked), /다른 기기/);
  assert.throws(
    () => setScheduleCell(s.shift, manager, { ...picked, value: 1 }),
    /다른 기기/,
  );
  const fresh = scheduleCellEditState(s.shift, skipped.id, 'e-a');
  for (const role of ['employee', 'newcomer', 'tablet'])
    assert.throws(
      () =>
        setScheduleCell(s.shift, { ...manager, role }, { ...fresh, value: 1 }),
      /관리자/,
    );
});

test('화면과 서버가 시간순 최신 적용을 동일하게 판단하고 현재 칸을 이동한다', () => {
  const s = fixture();
  const old = add(s, now - 60000);
  approve(s, old, now - 60000);
  const latest = add(s);
  approve(s, latest);
  s.shift.schedule.columns.reverse();
  const view = { ...s.shift, schedule: scheduleSnapshot(s, manager, now) };
  const picked = scheduleCellEditState(view, latest.id, 'e-a');
  assert.equal(picked.latestAppliedColumnId, latest.id);
  assert.equal(scheduleCellEditConflict(view, picked), null);
  setScheduleCell(s.shift, manager, { ...picked, value: 9 });
  assert.equal(assignedTable(s.shift, 'e-a'), 9);
  assert.equal(latest.appliedEntries['e-a'], 9);
});

test('반영 대기 화면도 저장할 수 있고 적용 상태로 바뀌면 새 내용을 불러온다', () => {
  const s = fixture();
  const c = add(s);
  const view = { ...s.shift, schedule: scheduleSnapshot(s, manager, now) };
  const picked = scheduleCellEditState(view, c.id, 'e-a');
  assert.equal(view.schedule.columns[0].status, 'due');
  assert.equal(picked.columnStatus, 'draft');
  assert.equal(scheduleCellEditConflict(view, picked), null);
  setScheduleCell(s.shift, manager, { ...picked, value: 3 });
  const draft = scheduleCellEditState(s.shift, c.id, 'e-a');
  approve(s, c);
  assert.match(scheduleCellEditConflict(s.shift, draft), /상태가 변경/);
  assert.equal(
    scheduleCellEditConflict(
      s.shift,
      scheduleCellEditState(s.shift, c.id, 'e-a'),
    ),
    null,
  );
});

test('최신 적용 칸 수정은 해당 직원만 현재 이동하고 알림은 선택 발송한다', () => {
  const s = fixture(),
    c = add(s);
  approve(s, c);
  const original = structuredClone(s.shift);
  setScheduleCell(
    s.shift,
    manager,
    {
      columnId: c.id,
      employeeId: 'e-a',
      value: 'wait',
      columnStatus: 'applied',
      latestAppliedColumnId: c.id,
      attendance: 'present',
      cellVersion: 0,
      timeRevision: c.timeRevision,
    },
    now + 600000,
  );
  assert.equal(c.appliedEntries['e-a'], 'wait');
  assert.equal(assignedTable(s.shift, 'e-a'), null);
  assert.ok(s.shift.waiting.includes('e-a'));
  assert.equal(assignedTable(s.shift, 'e-b'), assignedTable(original, 'e-b'));
  assert.equal(s.shift.round, original.round);
  assert.equal(s.shift.assignmentRevision, original.assignmentRevision + 1);
  assert.equal(s.shift.statistics['e-a'].work, 70);
  assert.equal(s.shift.statistics['e-a'].rest, 0);
  recordTime(s.shift, now + 1200000);
  assert.equal(s.shift.statistics['e-a'].rest, 10);
  assert.equal(s.notices.length, 0);
  assert.equal(s.outbox.length, 0);
  const draft = notificationDraft(
    s,
    describeChange(s, original, 'schedule-cell'),
  );
  assert.deepEqual(draft.selectedEmployeeIds, ['e-a']);
  notifyChange(
    s,
    manager,
    {
      assignmentId: draft.assignmentId,
      changeId: draft.changeId,
      employeeIds: ['e-a'],
      managers: false,
    },
    now + 1200000,
  );
  assert.deepEqual(s.notices[0].userIds, ['a']);
});

test('최신 배정 수정도 미출근·퇴근자를 현재 배치에 복원하지 않는다', () => {
  const s = fixture(),
    c = add(s);
  approve(s, c);
  setAttendance(s.shift, 'e-a', 'left', now + 1000);
  const before = structuredClone(s.shift.assignments);
  for (const id of ['e-a', 'e-late']) {
    cell(s, c, id, 9, { columnStatus: 'applied' });
    assert.equal(c.appliedEntries[id], 9);
    assert.ok(!Object.values(s.shift.assignments).flat().includes(id));
    assert.ok(!s.shift.waiting.includes(id));
  }
  assert.deepEqual(s.shift.assignments, before);
});

test('선택 중 최신 적용 시간 또는 출근 상태가 바뀌면 다시 선택해야 한다', () => {
  const s = fixture(),
    old = add(s, now - 60000);
  approve(s, old, now - 60000);
  const latest = add(s);
  approve(s, latest);
  assert.throws(
    () =>
      cell(s, old, 'e-a', 9, {
        columnStatus: 'applied',
        latestAppliedColumnId: old.id,
      }),
    /최신 배정/,
  );
  setAttendance(s.shift, 'e-a', 'left', now + 1000);
  assert.throws(
    () =>
      cell(s, latest, 'e-a', 9, {
        columnStatus: 'applied',
        attendance: 'present',
      }),
    /출근 상태/,
  );
});

test('최신 수동 수정의 예외는 허용하고 경고에 반영한다', () => {
  const s = fixture(),
    c = add(s);
  approve(s, c);
  s.shift.employees.find((e) => e.id === 'e-a').fixedTable = 1;
  s.shift.employees.find((e) => e.id === 'e-b').blockedTables = [7];
  cell(s, c, 'e-a', 7, { columnStatus: 'applied' });
  cell(s, c, 'e-b', 7, { columnStatus: 'applied' });
  const warnings = assignmentWarnings(s.shift);
  assert.ok(!warnings.some((w) => /고정|불가/.test(w)));
  for (const expected of ['비활성', '설정 인원', '신입'])
    assert.ok(
      warnings.some((w) => w.includes(expected)),
      expected,
    );
});
