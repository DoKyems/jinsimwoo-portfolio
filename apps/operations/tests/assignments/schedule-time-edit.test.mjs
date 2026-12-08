import test from 'node:test';
import assert from 'node:assert/strict';
import { newShift, assignedTable } from '../../domain/assignments/rotation.mjs';
import { syncAutomaticSchedule } from '../../domain/notifications/schedule-notifications.mjs';
import * as schedule from '../../domain/assignments/manual-schedule.mjs';

const now = Date.parse('2026-10-08T19:30:00+09:00');
const actor = { id: 'manager', name: '관리', role: 'manager' };
function fixture() {
  const shift = newShift(now);
  const column = schedule.addScheduleColumn(
    shift,
    actor,
    { id: 'column-time-test', at: now + 60000 },
    now,
  );
  column.entries = { 'employee-a': 2, 'employee-b': 'wait' };
  return { shift, column };
}

test('시간 편집 상태는 예정·반영 대기·적용·건너뜀 열 모두 열 수 있다', () => {
  for (const status of ['draft', 'due', 'applied', 'skipped']) {
    const { shift, column } = fixture();
    column.status = status;
    const selected = schedule.scheduleTimeEditState(shift, column.id);
    assert.deepEqual(selected, {
      columnId: column.id,
      revision: column.revision,
      at: column.at,
      status: status === 'due' ? 'draft' : status,
    });
    assert.equal(schedule.scheduleTimeEditConflict(shift, selected), null);
  }
});

function appliedFixture() {
  const shift = newShift(now - 7200000);
  shift.employees = [
    {
      id: 'employee-a',
      name: '민주',
      role: 'employee',
      attendance: 'present',
      blockedTables: [],
      fixedTable: null,
    },
  ];
  const s = {
    shift,
    users: [],
    notices: [],
    outbox: [],
    sessions: [],
    subscriptions: [],
  };
  const old = schedule.addScheduleColumn(
    shift,
    actor,
    { id: 'old-column', at: now - 5400000 },
    now,
  );
  old.entries = { 'employee-a': 1 };
  syncAutomaticSchedule(s, old.at);
  const current = schedule.addScheduleColumn(
    shift,
    actor,
    { id: 'current-column', at: now - 1800000 },
    now,
  );
  current.entries = { 'employee-a': 2 };
  syncAutomaticSchedule(s, current.at);
  return { s, old, current };
}
const retime = (s, c, at) =>
  schedule.editScheduleTime(
    s.shift,
    actor,
    { ...schedule.scheduleTimeEditState(s.shift, c.id), at },
    now,
  );

test('적용된 시간의 앞뒤 순서를 바꿔도 현재 위치·배정 내용·통계·알림을 유지한다', () => {
  const { s, old, current } = appliedFixture();
  const before = structuredClone(s);
  const picked = schedule.scheduleCellEditState(
    s.shift,
    current.id,
    'employee-a',
  );
  retime(s, old, now + 3600000);
  retime(s, current, now - 7200000);
  assert.equal(schedule.latestAppliedColumnId(s.shift), current.id);
  assert.equal(
    schedule.latestAppliedColumnId({
      ...s.shift,
      schedule: schedule.scheduleSnapshot(s, actor, now),
    }),
    current.id,
  );
  assert.deepEqual(s.shift.assignments, before.shift.assignments);
  assert.deepEqual(s.shift.statistics, before.shift.statistics);
  assert.deepEqual(
    old.appliedEntries,
    before.shift.schedule.columns[0].appliedEntries,
  );
  assert.deepEqual(
    current.appliedEntries,
    before.shift.schedule.columns[1].appliedEntries,
  );
  assert.equal(s.shift.assignmentRevision, before.shift.assignmentRevision);
  assert.equal(s.shift.round, before.shift.round);
  assert.match(
    schedule.scheduleCellEditConflict(s.shift, picked),
    /시간이 변경/,
  );
  assert.equal(syncAutomaticSchedule(s, now + 3600000).applied, false);
  assert.deepEqual(s.notices, before.notices);
  assert.deepEqual(s.outbox, before.outbox);
  assert.equal(s.shift.events[0].type, 'schedule-time-correction');
  assert.equal(s.shift.events[0].currentChanged, false);
});

test('기록 시간 수정 뒤에도 늦게 추가한 과거 배정은 현재 위치를 되돌리지 않고 다음 배정은 제때 적용한다', () => {
  const { s, old, current } = appliedFixture();
  retime(s, old, now + 3600000);
  retime(s, current, now - 7200000);
  const late = schedule.addScheduleColumn(
    s.shift,
    actor,
    { id: 'late-column', at: now - 3600000 },
    now,
  );
  late.entries = { 'employee-a': 7 };
  assert.equal(syncAutomaticSchedule(s, now).applied, false);
  assert.equal(late.status, 'skipped');
  assert.equal(assignedTable(s.shift, 'employee-a'), 2);
  const same = schedule.addScheduleColumn(
    s.shift,
    actor,
    { id: 'same-column', at: now - 1800000 },
    now,
  );
  same.entries = { 'employee-a': 8 };
  assert.equal(syncAutomaticSchedule(s, now).applied, false);
  assert.equal(same.status, 'skipped');
  assert.equal(assignedTable(s.shift, 'employee-a'), 2);
  const next = schedule.addScheduleColumn(
    s.shift,
    actor,
    { id: 'next-column', at: now + 1800000 },
    now,
  );
  next.entries = { 'employee-a': 3 };
  assert.equal(syncAutomaticSchedule(s, now + 1800000).applied, true);
  assert.equal(assignedTable(s.shift, 'employee-a'), 3);
  assert.equal(schedule.latestAppliedColumnId(s.shift), next.id);
});

test('기존 저장 데이터의 시간 수정도 현재 열과 발송 이력을 보존한다', () => {
  const { s, old, current } = appliedFixture();
  delete old.appliedScheduledAt;
  delete current.appliedScheduledAt;
  current.notifiedUserIds = ['already-notified'];
  retime(s, current, now - 7200000);
  retime(s, old, now + 3600000);
  assert.equal(schedule.latestAppliedColumnId(s.shift), current.id);
  assert.deepEqual(current.notifiedUserIds, ['already-notified']);
  assert.equal(assignedTable(s.shift, 'employee-a'), 2);
});

test('건너뛴 시간 수정은 배정을 다시 예약하지 않으며 적용된 시간도 삭제는 막는다', () => {
  const { s, current } = appliedFixture();
  const skipped = schedule.addScheduleColumn(
    s.shift,
    actor,
    { id: 'skipped-column', at: now - 3600000 },
    now,
  );
  skipped.entries = { 'employee-a': 9 };
  syncAutomaticSchedule(s, now);
  retime(s, skipped, now + 60000);
  assert.equal(skipped.status, 'skipped');
  assert.equal(syncAutomaticSchedule(s, now + 60000).applied, false);
  assert.equal(assignedTable(s.shift, 'employee-a'), 2);
  assert.deepEqual(skipped.entries, { 'employee-a': 9 });
  assert.throws(
    () =>
      schedule.removeScheduleColumn(s.shift, actor, {
        columnId: current.id,
        revision: current.revision,
      }),
    /삭제/,
  );
});

test('같은 시간 저장은 기존 배정 버전과 알림 상태를 변경하지 않는다', () => {
  const { s, current } = appliedFixture();
  const before = structuredClone(s);
  retime(s, current, current.at);
  assert.deepEqual(s, before);
});

test('다른 기기에서 시간·배정·상태가 바뀌거나 열이 삭제되면 시간 덮어쓰기를 막는다', () => {
  for (const change of ['time', 'entry', 'applied', 'remove']) {
    const { shift, column } = fixture();
    const picked = schedule.scheduleTimeEditState(shift, column.id);
    if (change === 'remove') shift.schedule.columns = [];
    else if (change === 'applied') column.status = 'applied';
    else {
      column.revision++;
      if (change === 'time') column.at += 60000;
    }
    assert.match(
      schedule.scheduleTimeEditConflict(shift, picked),
      /변경|삭제|수정/,
    );
  }
});

test('예정 시간 변경은 배정 내용을 보존하고 중복 시간·잘못된 시간·권한 없는 요청은 차단한다', () => {
  const { shift, column } = fixture();
  const before = structuredClone(column.entries);
  const request = {
    ...schedule.scheduleTimeEditState(shift, column.id),
    at: now + 120000,
  };
  for (const role of ['employee', 'newcomer', 'tablet'])
    assert.throws(
      () => schedule.editScheduleTime(shift, { ...actor, role }, request),
      /관리자/,
    );
  assert.throws(
    () => schedule.editScheduleTime(shift, actor, { ...request, at: NaN }),
    /날짜와 시간/,
  );
  schedule.addScheduleColumn(
    shift,
    actor,
    { id: 'another-column', at: now + 180000 },
    now,
  );
  assert.throws(
    () =>
      schedule.editScheduleTime(shift, actor, { ...request, at: now + 180000 }),
    /같은 시간/,
  );
  schedule.editScheduleTime(shift, actor, request, now);
  assert.equal(column.at, request.at);
  assert.deepEqual(column.entries, before);
  assert.throws(
    () =>
      schedule.editScheduleTime(shift, actor, { ...request, at: now + 240000 }),
    /다른 기기|변경/,
  );
});
