import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarPreview } from '../../domain/calendar/calendar-preview.mjs';

test('남직원 다음에 해당 날짜의 관리자 전원을 보여 주고 직원을 구분한다', () => {
  const entries = [
    { id: 'staff', role: 'employee' },
    { id: 'manager1', role: 'manager' },
    { id: 'male', role: 'male_staff' },
    { id: 'manager2', role: 'manager' },
    { id: 'new', role: 'newcomer' },
  ];
  const groups = calendarPreview(entries);
  assert.deepEqual(
    groups.male.map((e) => e.id),
    ['male'],
  );
  assert.deepEqual(
    groups.managers.map((e) => e.id),
    ['manager1', 'manager2'],
  );
  assert.deepEqual(
    groups.staff.map((e) => e.id),
    ['staff', 'new'],
  );
  assert.equal(entries[0].id, 'staff');
  assert.equal(
    new Set([...groups.male, ...groups.managers, ...groups.staff]).size,
    entries.length,
  );
});
test('개발자 겸 남직원은 남직원에 한 번만 포함한다', () => {
  const person = {
    id: 'dual',
    role: 'developer',
    additionalRoles: ['male_staff'],
  };
  assert.deepEqual(calendarPreview([person]), {
    male: [person],
    managers: [],
    staff: [],
  });
});
test('빈 날짜에는 다른 날짜나 가입 관리자 명단을 섞지 않는다', () => {
  assert.deepEqual(calendarPreview(), { male: [], managers: [], staff: [] });
});
