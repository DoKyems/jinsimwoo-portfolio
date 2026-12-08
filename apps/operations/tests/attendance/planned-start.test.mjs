import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validPlannedStart,
  plannedStartLabel,
  defaultPlannedStart,
} from '../../domain/attendance/planned-start.mjs';
import { newShift } from '../../domain/assignments/rotation.mjs';
import {
  saveCalendarDay,
  setRosterPlannedStart,
  syncWorkCalendar,
} from '../../domain/calendar/work-calendar.mjs';
import { addRosterUsers, markAttendance } from '../../domain/attendance/workforce.mjs';
import { advanceWorkday } from '../../domain/attendance/workday.mjs';
const now = Date.parse('2026-09-18T17:00:00+09:00');
const manager = { id: 'manager', name: '관리', role: 'manager' };
const employee = { id: 'employee', name: '민주', role: 'employee' };
const fixture = () => ({
  users: [manager, employee],
  shift: newShift(now),
  archives: [],
  notices: [],
  outbox: [],
  workCalendar: { days: {}, closedDates: {} },
});
const save = (s, values = {}) =>
  saveCalendarDay(
    s,
    manager,
    {
      date: '2026-09-18',
      revision: s.workCalendar.days['2026-09-18']?.revision || 0,
      userIds: [employee.id],
      guests: [],
      ...values,
    },
    now,
  );

test('예정시간은 기본18시이고 예외시간은 수첩 표기로 표시한다', () => {
  assert.equal(validPlannedStart(), '18:00');
  assert.equal(plannedStartLabel(), '');
  assert.equal(plannedStartLabel('19:30'), '730');
  assert.equal(defaultPlannedStart({ role: 'male_staff' }), '16:30');
  assert.equal(
    defaultPlannedStart({ role: 'developer', additionalRoles: ['male_staff'] }),
    '16:30',
  );
  assert.equal(plannedStartLabel('16:30'), '430');
  assert.equal(plannedStartLabel('20:00'), '800');
  assert.equal(plannedStartLabel('00:15'), '1215');
  for (const bad of ['', null, 730, '730', '24:00', '19:60', '7:30'])
    assert.throws(() => validPlannedStart(bad));
});
test('남직원과 개발자 겸직은 기본 430을 숨기고 예외시간만 표시한다', () => {
  for (const person of [
    { role: 'male_staff' },
    { role: 'developer', additionalRoles: ['male_staff'] },
  ]) {
    assert.equal(plannedStartLabel(undefined, person), '');
    assert.equal(plannedStartLabel('16:30', person), '');
    assert.equal(plannedStartLabel('18:00', person), '600');
    assert.equal(plannedStartLabel('19:30', person), '730');
  }
  assert.equal(plannedStartLabel('16:30', employee), '430');
  assert.equal(plannedStartLabel('18:00', employee), '');
});
test('가입 직원과 미가입 직원의 스케줄 예정시간을 미출근 상태로 가져온다', () => {
  const s = fixture();
  save(s, {
    plannedStarts: { employee: '19:30' },
    guests: [
      {
        id: 'guest-12345',
        name: '신입',
        role: 'newcomer',
        plannedStart: '20:00',
      },
    ],
  });
  assert.deepEqual(
    s.shift.employees.map((e) => [e.name, e.plannedStart, e.attendance]),
    [
      ['민주', '19:30', 'pending'],
      ['신입', '20:00', 'pending'],
    ],
  );
  assert.deepEqual(s.shift.assignments, {});
  syncWorkCalendar(s, now + 1000);
  assert.equal(s.shift.employees.length, 2);
});
test('스케줄 예정시간 수정은 이미 가져온 직원에게 반영하고 실제 출근 기록은 유지한다', () => {
  const s = fixture();
  save(s);
  const e = s.shift.employees[0];
  markAttendance(s, manager, e.id, 'present', now);
  const records = structuredClone(e.attendanceEntries);
  save(s, { plannedStarts: { employee: '19:30' } });
  assert.equal(e.plannedStart, '19:30');
  assert.equal(e.attendance, 'present');
  assert.deepEqual(e.attendanceEntries, records);
  save(s); // old client must preserve the time
  assert.equal(e.plannedStart, '19:30');
});
test('당일 출근표 수정은 스케줄에도 반영하고 동시 수정·직원 권한을 차단한다', () => {
  const s = fixture();
  save(s);
  const e = s.shift.employees[0];
  const body = { id: e.id, previousStart: '18:00', plannedStart: '19:30' };
  assert.throws(() => setRosterPlannedStart(s, employee, body, now));
  setRosterPlannedStart(s, manager, body, now);
  assert.equal(
    s.workCalendar.days['2026-09-18'].entries[0].plannedStart,
    '19:30',
  );
  assert.equal(s.workCalendar.days['2026-09-18'].revision, 2);
  assert.throws(() => setRosterPlannedStart(s, manager, body, now));
  assert.throws(() => save(s, { revision: 1 }));
});
test('당일 직접 추가에 예정시간을 지정하고 다른 날에는 기본시간을 사용한다', () => {
  const s = fixture();
  addRosterUsers(s, manager, [employee.id], s.shift.id, now, '19:30');
  assert.equal(s.shift.employees[0].plannedStart, '19:30');
  advanceWorkday(s, Date.parse('2026-09-19T12:00:00+09:00'));
  addRosterUsers(s, manager, [employee.id], s.shift.id, now + 86400000);
  assert.equal(s.shift.employees[0].plannedStart, '18:00');
});
