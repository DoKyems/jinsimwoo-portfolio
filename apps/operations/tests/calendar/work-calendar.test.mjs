import test from 'node:test';
import assert from 'node:assert/strict';
import { newShift, workdayDate } from '../../domain/assignments/rotation.mjs';
import {
  advanceWorkday,
  finishShift,
  workdayCutoff,
} from '../../domain/attendance/workday.mjs';
import {
  saveCalendarDay,
  syncWorkCalendar,
  needsCalendarSync,
  calendarSnapshot,
  calendarEntries,
} from '../../domain/calendar/work-calendar.mjs';
import {
  addRosterUsers,
  removeRosterEmployee,
  markAttendance,
  linkWorkforce,
} from '../../domain/attendance/workforce.mjs';
import { migrateManualSchedule } from '../../domain/assignments/manual-schedule.mjs';
import { customerSuggestions } from '../../domain/customers/customer-suggestions.mjs';
const at = (date, time = '13:00:00') => Date.parse(`${date}T${time}+09:00`);
const now = at('2026-09-14');
const manager = { id: 'm', name: '관리', role: 'manager' };
const fixture = () => ({
  users: [
    manager,
    { id: 'a', name: '민주', role: 'employee' },
    { id: 'b', name: '서하', role: 'newcomer' },
  ],
  shift: newShift(now),
  archives: [],
  notices: [],
  outbox: [],
  accountAudit: [],
  workCalendar: { days: {}, closedDates: {} },
});
const save = (s, ids = ['a'], guests = [], date = '2026-09-14', clock = now) =>
  saveCalendarDay(
    s,
    manager,
    {
      date,
      revision: s.workCalendar.days[date]?.revision || 0,
      userIds: ids,
      guests,
    },
    clock,
  );

test('남직원은 스케줄 맨 앞에 표시하고 출근·배정에는 추가하지 않는다', () => {
  const s = fixture();
  s.users.push({ id: 'male', name: '남직원', role: 'male_staff' });
  save(s, ['a', 'male', 'b']);
  linkWorkforce(s, now);
  for (let i = 0; i < 3; i++) syncWorkCalendar(s, now + i);
  assert.deepEqual(
    calendarEntries(s, '2026-09-14').map((e) => e.userId),
    ['male', 'a', 'b'],
  );
  assert.deepEqual(
    s.shift.employees.map((e) => e.userId),
    ['a', 'b'],
  );
  assert.equal(needsCalendarSync(s), false);
  assert.throws(() => addRosterUsers(s, manager, ['male'], s.shift.id, now));
  save(s, ['male']);
  assert.equal(s.shift.employees.length, 0);
  assert.equal(needsCalendarSync(s), false);
  assert.equal(
    calendarSnapshot(s, s.users[1], 'all').days['2026-09-14'].entries[0].userId,
    'male',
  );
});

test('이름으로 입력한 가입 남직원도 스케줄에만 등록한다', () => {
  const s = fixture();
  s.users.push({ id: 'male', name: '도움', role: 'male_staff' });
  save(s, [], [{ id: 'male-name-entry', name: '도움', role: 'employee' }]);
  assert.equal(calendarEntries(s, s.shift.date)[0].role, 'male_staff');
  assert.equal(s.shift.employees.length, 0);
  assert.equal(needsCalendarSync(s), false);
});

test('스케줄 조회 인덱스는 이름 연결과 계정 변경·조회 범위를 보존한다', () => {
  const s = fixture();
  s.users.push({ id: 'duplicate', name: ' 민주 ', role: 'male_staff' });
  s.workCalendar.days['2026-09-14'] = {
    revision: 1,
    entries: [
      { id: 'manual-entry', name: ' 민주 ', role: 'employee' },
      { id: 'second-entry', userId: 'b' },
    ],
  };
  const first = calendarSnapshot(s, s.users[1], 'own');
  assert.equal(first.days['2026-09-14'].entries.length, 1);
  assert.equal(first.days['2026-09-14'].entries[0].userId, 'a');
  assert.equal(first.days['2026-09-14'].revision, undefined);
  s.users[1].role = 'developer';
  s.users[1].additionalRoles = ['male_staff'];
  s.users[1].disabled = true;
  const updated = calendarSnapshot(s, manager, 'all').days['2026-09-14'];
  assert.equal(updated.revision, 1);
  assert.equal(updated.entries[0].userId, 'a');
  assert.equal(updated.entries[0].plannedStart, '16:30');
  assert.equal(updated.entries[0].disabled, true);
  assert.deepEqual(updated.entries[0].additionalRoles, ['male_staff']);
  s.users[1].additionalRoles = [];
  assert.deepEqual(
    calendarSnapshot(s, manager, 'all').days['2026-09-14'].entries.map(
      (e) => e.userId,
    ),
    ['b'],
  );
});
test('한국 정오가 근무일 경계이며 자정과 새벽은 이전 근무일이다', () => {
  for (const time of ['00:00:00', '04:00:00', '11:59:59'])
    assert.equal(workdayDate(at('2026-09-15', time)), '2026-09-14');
  assert.equal(workdayDate(at('2026-09-15', '12:00:00')), '2026-09-15');
});
test('오늘 스케줄 저장은 미출근으로 한 번만 반영하고 배정에 참여시키지 않는다', () => {
  const s = fixture();
  save(s, ['a', 'b']);
  const ids = s.shift.employees.map((e) => e.id);
  for (let i = 0; i < 5; i++) syncWorkCalendar(s, now + i);
  assert.deepEqual(
    s.shift.employees.map((e) => e.id),
    ids,
  );
  assert.ok(
    s.shift.employees.every(
      (e) =>
        e.attendance === 'pending' &&
        e.fixedTable === null &&
        !e.blockedTables.length,
    ),
  );
  assert.deepEqual(s.shift.waiting, []);
  assert.deepEqual(s.shift.assignments, {});
  assert.equal(needsCalendarSync(s), false);
});
test('미래 스케줄은 정오에 이전 근무를 보관한 뒤 자동 반영한다', () => {
  const s = fixture();
  save(s);
  markAttendance(s, manager, s.shift.employees[0].id, 'present', now);
  save(s, ['b'], [], '2026-09-15');
  const oldId = s.shift.id;
  advanceWorkday(s, at('2026-09-15', '00:30:00'));
  assert.equal(s.shift.id, oldId);
  advanceWorkday(s, at('2026-09-15', '12:00:00'));
  syncWorkCalendar(s, at('2026-09-15', '12:00:00'));
  assert.equal(s.archives.length, 1);
  assert.equal(s.archives[0].completedAt, at('2026-09-15', '12:00:00'));
  assert.equal(s.shift.date, '2026-09-15');
  assert.deepEqual(
    s.shift.employees.map((e) => [e.userId, e.attendance]),
    [['b', 'pending']],
  );
  advanceWorkday(s, at('2026-09-15', '12:01:00'));
  syncWorkCalendar(s);
  assert.equal(s.archives.length, 1);
});
test('오늘 스케줄에서 해제하면 미출근만 제외하고 출근·퇴근 기록은 보존한다', () => {
  const s = fixture();
  s.users.push({ id: 'c', name: '담우', role: 'employee' });
  save(s, ['a', 'b', 'c']);
  markAttendance(s, manager, s.shift.employees[1].id, 'present', now);
  markAttendance(s, manager, s.shift.employees[2].id, 'present', now);
  markAttendance(s, manager, s.shift.employees[2].id, 'left', now + 1000);
  save(s, []);
  assert.deepEqual(
    s.shift.employees.map((e) => [e.userId, e.attendance]),
    [
      ['b', 'present'],
      ['c', 'left'],
    ],
  );
  assert.equal(s.shift.employees[1].attendanceEntries.length, 1);
});
test('미리 수동 추가한 직원도 스케줄 연결 후 미출근 해제 규칙을 따른다', () => {
  const s = fixture();
  addRosterUsers(s, manager, ['a'], s.shift.id, now);
  const id = s.shift.employees[0].id;
  save(s);
  assert.equal(s.shift.employees[0].id, id);
  assert.ok(s.shift.employees[0].calendarEntryId);
  save(s, []);
  assert.equal(s.shift.employees.length, 0);
});
test('출근관리에서 직접 제외한 직원은 폴링으로 복구하지 않고 달력에서 명시적 재선택 시 추가한다', () => {
  const s = fixture();
  save(s);
  removeRosterEmployee(s, manager, s.shift.employees[0].id);
  syncWorkCalendar(s);
  assert.equal(s.shift.employees.length, 0);
  assert.equal(needsCalendarSync(s), false);
  save(s, []);
  save(s);
  assert.equal(s.shift.employees.length, 1);
});
test('영업종료 후에는 같은 근무일의 달력 저장과 조회로 명단이 재생성되지 않는다', () => {
  const s = fixture();
  save(s);
  save(s, ['b'], [], '2026-09-15');
  finishShift(s, manager, s.shift.id, now + 1000);
  save(s, ['a', 'b'], [], '2026-09-14', now + 2000);
  syncWorkCalendar(s);
  assert.equal(s.shift.employees.length, 0);
  advanceWorkday(s, at('2026-09-15', '12:00:00'));
  syncWorkCalendar(s);
  assert.equal(s.shift.employees[0].userId, 'b');
});
test('미가입 직원이 가입해도 달력 항목·당일 직원·배정표 ID를 유지한다', () => {
  const s = fixture();
  save(s, [], [{ id: 'guest-0001', name: '가온', role: 'employee' }]);
  const id = s.shift.employees[0].id;
  s.shift.schedule.columns = [{ id: 'column-01', entries: { [id]: 2 } }];
  s.users.push({ id: 'new-account', name: '가온', role: 'employee' });
  linkWorkforce(s);
  save(s, ['new-account']);
  assert.equal(s.shift.employees.length, 1);
  assert.equal(s.shift.employees[0].id, id);
  assert.equal(s.workCalendar.days['2026-09-14'].entries[0].id, 'guest-0001');
  assert.equal(s.shift.schedule.columns[0].entries[id], 2);
  assert.deepEqual(s.shift.calendarExcluded || [], []);
});
test('같은 미가입 항목 ID를 해제 후 재선택해도 당일 명단에 다시 반영한다', () => {
  const s = fixture(),
    guest = { id: 'guest-0003', name: '현우', role: 'newcomer' };
  save(s, [], [guest]);
  save(s, []);
  save(s, [], [guest]);
  assert.equal(s.shift.employees.length, 1);
});
test('달력은 전체 직원에게 조회되며 수정은 관리자 이상만, 계정 비밀은 공개하지 않는다', () => {
  const s = fixture();
  s.users[1].passwordHash = 'secret';
  s.users[1].phone = '01099999999';
  save(s, ['a', 'b']);
  const snapshot = calendarSnapshot(s, s.users[1], 'all');
  assert.equal(snapshot.days['2026-09-14'].entries.length, 2);
  assert.ok(!JSON.stringify(snapshot).includes('secret'));
  assert.ok(!JSON.stringify(snapshot).includes('01099999999'));
  assert.throws(() =>
    saveCalendarDay(
      s,
      s.users[1],
      { date: '2026-09-14', revision: 1, userIds: [], guests: [] },
      now,
    ),
  );
});
test('같은 날짜 수정 충돌은 거부하고 다른 날짜의 수정은 유지한다', () => {
  const s = fixture();
  save(s);
  save(s, ['b'], [], '2026-09-15');
  assert.throws(
    () =>
      saveCalendarDay(
        s,
        manager,
        { date: '2026-09-14', revision: 0, userIds: ['b'], guests: [] },
        now,
      ),
    /다른 기기/,
  );
  assert.equal(s.workCalendar.days['2026-09-14'].entries[0].userId, 'a');
  assert.equal(s.workCalendar.days['2026-09-15'].entries[0].userId, 'b');
});
test('잘못된 날짜·과거 날짜·중복 이름·비활성·100명 초과를 거부한다', () => {
  const s = fixture();
  for (const date of ['2026-02-30', '2026-09-13', 'oops'])
    assert.throws(() => save(s, [], [], date));
  assert.throws(() =>
    save(s, ['a'], [{ id: 'guest-0002', name: '민주', role: 'newcomer' }]),
  );
  s.users[1].disabled = true;
  assert.throws(() => save(s));
  assert.throws(() => save(s, Array(101).fill('b')));
});
test('비활성 직원은 자동 추가되지 않으며 재활성화 후 한 번 반영한다', () => {
  const s = fixture();
  save(s, ['a'], [], '2026-09-15');
  s.users[1].disabled = true;
  advanceWorkday(s, at('2026-09-15'));
  syncWorkCalendar(s);
  assert.equal(s.shift.employees.length, 0);
  s.users[1].disabled = false;
  assert.equal(needsCalendarSync(s), true);
  syncWorkCalendar(s);
  assert.equal(needsCalendarSync(s), false);
});
test('정원 100명일 때 불가능한 추가로 변경 없는 저장을 반복하지 않는다', () => {
  const s = fixture();
  s.shift.employees = Array.from({ length: 100 }, (_, i) => ({
    id: 'x' + i,
    name: '명' + i,
    attendance: 'pending',
  }));
  save(s);
  assert.equal(s.shift.employees.length, 100);
  assert.equal(needsCalendarSync(s), false);
  s.shift.employees.pop();
  assert.equal(needsCalendarSync(s), true);
  syncWorkCalendar(s);
  assert.equal(s.shift.employees.length, 100);
});
test('오전의 기존 자정 기준 데이터는 출근 기록과 ID를 유지하며 오늘 스케줄을 닫지 않는다', () => {
  const s = fixture();
  save(s);
  const id = s.shift.id;
  s.shift.date = '2026-09-15';
  advanceWorkday(s, at('2026-09-15', '09:00:00'));
  assert.equal(s.shift.id, id);
  assert.equal(s.shift.date, '2026-09-14');
  assert.equal(s.shift.employees.length, 1);
  assert.deepEqual(s.workCalendar.closedDates, {});
});
test('여러 날 후 재개하면 중간 날의 빈 근무를 생성하지 않는다', () => {
  const s = fixture();
  save(s);
  save(s, ['b'], [], '2026-09-17');
  advanceWorkday(s, at('2026-09-17'));
  syncWorkCalendar(s);
  assert.equal(s.archives.length, 1);
  assert.equal(s.shift.date, '2026-09-17');
  assert.equal(s.shift.employees[0].userId, 'b');
});
test('이관 통계와 출근은 같은 정오 시각에 마감하고 출근보다 이른 퇴근을 만들지 않는다', () => {
  const s = fixture();
  save(s);
  const e = s.shift.employees[0];
  const start = at('2026-09-14', '23:00:00');
  markAttendance(s, manager, e.id, 'present', start);
  s.shift.running = true;
  s.shift.accountedAt = start;
  s.shift.assignments = { 1: [e.id] };
  const cutoff = workdayCutoff(s.shift, at('2026-09-15', '15:00:00'));
  migrateManualSchedule(s, cutoff);
  advanceWorkday(s, at('2026-09-15', '15:00:00'));
  assert.equal(s.archives[0].statistics[e.id].work, 780);
  assert.equal(
    s.archives[0].employees[0].attendanceEntries[0].outAt,
    at('2026-09-15', '12:00:00'),
  );
  const late = fixture();
  save(late);
  markAttendance(
    late,
    manager,
    late.shift.employees[0].id,
    'present',
    at('2026-09-15', '14:00:00'),
  );
  advanceWorkday(late, at('2026-09-15', '15:00:00'));
  const entry = late.archives[0].employees[0].attendanceEntries[0];
  assert.ok(entry.outAt >= entry.inAt);
});
test('단골 추천은 이름·번호를 묶고 최근 인원을 채우며 같은 이름의 다른 번호는 구분한다', () => {
  const r = (date, name, phone, guests = 2) => ({
    date,
    time: '18:00',
    name,
    phone,
    guests,
    memo: '복사하지 않을 메모',
  });
  const source = [
    r('2026-09-01', '단골', '010-1234-5678'),
    r('2026-09-10', '단골', '01012345678', 4),
    r('2026-09-11', '단골', '01000000000'),
    r('2026-09-12', '다른분', ''),
  ];
  const all = customerSuggestions(source);
  assert.equal(all.length, 3);
  assert.equal(all[0].count, 2);
  assert.equal(all[0].guests, 4);
  assert.equal(all[0].memo, undefined);
  assert.equal(customerSuggestions(source, '1234')[0].name, '단골');
  assert.equal(customerSuggestions(source, '없음').length, 0);
});
