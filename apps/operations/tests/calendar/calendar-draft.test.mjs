import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calendarDraftWithName,
  isCalendarNameSubmit,
} from '../../domain/calendar/calendar-draft.mjs';
import { saveCalendarDay, calendarEntries } from '../../domain/calendar/work-calendar.mjs';
import { newShift } from '../../domain/assignments/rotation.mjs';

const now = Date.parse('2026-10-29T18:00:00+09:00');
const manager = { id: 'manager', name: '관리', role: 'manager' };
const draft = () => ({
  date: '2026-10-29',
  revision: 0,
  userIds: [],
  guests: [],
  plannedStarts: {},
});
const store = () => ({
  users: [manager],
  shift: newShift(now),
  archives: [],
  notices: [],
  outbox: [],
  accountAudit: [],
  workCalendar: { days: {}, closedDates: {} },
});

test('추가 버튼을 거치지 않은 이름도 저장 요청과 당일 출근 명단에 포함한다', () => {
  const s = store();
  const original = draft();
  const next = calendarDraftWithName(original, s.users, '  새봄  ', 'newcomer');
  saveCalendarDay(s, manager, next, now);
  const restored = calendarEntries(
    JSON.parse(JSON.stringify(s)),
    original.date,
  );
  assert.equal(restored[0].name, '새봄');
  assert.equal(restored[0].role, 'newcomer');
  assert.equal(restored[0].plannedStart, '18:00');
  assert.equal(s.shift.employees[0].name, '새봄');
  assert.equal(s.shift.employees[0].attendance, 'pending');
  assert.equal(original.guests.length, 0);
});
test('연속 이름 추가는 저장된 revision으로 같은 날짜에 누적된다', () => {
  const s = store();
  let next = calendarDraftWithName(draft(), s.users, '새봄', 'newcomer');
  saveCalendarDay(s, manager, next, now);
  next = calendarDraftWithName(
    { ...next, revision: 1 },
    s.users,
    '가온',
    'employee',
  );
  saveCalendarDay(s, manager, next, now);
  assert.deepEqual(
    calendarEntries(s, next.date).map((e) => e.name),
    ['새봄', '가온'],
  );
  assert.equal(s.workCalendar.days[next.date].revision, 2);
  assert.equal(s.shift.employees.length, 2);
});
test('가입 직원은 정규화한 이름으로 연결하고 남직원 기본 시간을 유지한다', () => {
  const male = { id: 'male', name: '도움', role: 'male_staff' };
  const result = calendarDraftWithName(draft(), [male], ' 도움 ', 'newcomer');
  assert.deepEqual(result.userIds, ['male']);
  assert.equal(result.guests.length, 0);
  assert.equal(result.plannedStarts.male, '16:30');
});
test('중복·비활성·제외 등급·잘못된 이름은 기존 명단을 바꾸지 않는다', () => {
  const first = calendarDraftWithName(draft(), [], '새봄', 'newcomer');
  assert.throws(
    () => calendarDraftWithName(first, [], '새봄 ', 'newcomer'),
    /이미 선택/,
  );
  assert.throws(
    () =>
      calendarDraftWithName(
        first,
        [{ id: 'a', name: '가온', role: 'employee', disabled: true }],
        '가온',
        'newcomer',
      ),
    /비활성/,
  );
  assert.throws(
    () =>
      calendarDraftWithName(
        first,
        [{ id: 'b', name: '사장', role: 'owner' }],
        '사장',
        'newcomer',
      ),
    /스케줄/,
  );
  assert.throws(
    () => calendarDraftWithName(first, [], '새\n봄', 'newcomer'),
    /줄바꿈/,
  );
  assert.equal(first.guests.length, 1);
});
test('빈 입력 저장은 선택한 명단을 그대로 보존한다', () => {
  const original = draft();
  assert.equal(
    calendarDraftWithName(original, [], '   ', 'newcomer'),
    original,
  );
});
test('한글 조합 확정 Enter와 Safari 229는 추가를 실행하지 않는다', () => {
  assert.equal(
    isCalendarNameSubmit({ key: 'Enter', isComposing: true, keyCode: 13 }),
    false,
  );
  assert.equal(
    isCalendarNameSubmit({ key: 'Enter', isComposing: false, keyCode: 229 }),
    false,
  );
  assert.equal(
    isCalendarNameSubmit({ key: 'Enter', isComposing: false, keyCode: 13 }),
    true,
  );
});
