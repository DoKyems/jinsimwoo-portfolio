import test from 'node:test';
import assert from 'node:assert/strict';
import { newShift, workdayDate } from '../../domain/assignments/rotation.mjs';
import {
  markAttendance,
  ownAttendance,
  punchOwnAttendance,
} from '../../domain/attendance/workforce.mjs';
import {
  notifyAttendanceActivity,
  notifyOwnerActivity,
} from '../../domain/notifications/change-notifications.mjs';
import { relevantNotice } from '../../domain/notifications/notifications.mjs';

const now = Date.parse('2026-10-02T01:00:00+09:00');
const owner = { id: 'owner', role: 'owner', name: '손CEO' };
const employee = { id: 'employee', role: 'employee', name: '민주' };
function fixture() {
  const users = [
    owner,
    employee,
    ...['present', 'pending', 'left', 'off'].map((state) => ({
      id: 'manager-' + state,
      role: 'manager',
      name: state,
    })),
    { id: 'male-today', role: 'male_staff', name: '남직원' },
    { id: 'male-tomorrow', role: 'male_staff', name: '내일 근무' },
    {
      id: 'dual',
      role: 'developer',
      additionalRoles: ['male_staff'],
      name: '가온',
    },
    { id: 'developer', role: 'developer', name: '개발자' },
    { id: 'disabled', role: 'manager', disabled: true },
    { id: 'newcomer', role: 'newcomer' },
    { id: 'tablet', role: 'tablet' },
  ];
  const s = {
    users,
    shift: newShift(now),
    notices: [],
    outbox: [],
    sessions: [],
    subscriptions: [],
    workCalendar: { days: {}, closedDates: {} },
  };
  for (const u of users) {
    s.sessions.push({ userId: u.id, hash: u.id, expiresAt: now + 86400000 });
    s.subscriptions.push({ id: u.id, userId: u.id, sessionHash: u.id });
  }
  s.shift.employees = [
    {
      ...employee,
      id: 'roster-employee',
      userId: employee.id,
      attendance: 'pending',
      attendanceEntries: [],
    },
    ...['present', 'pending', 'left'].map((attendance) => ({
      id: 'roster-' + attendance,
      userId: 'manager-' + attendance,
      name: attendance,
      role: 'manager',
      attendance,
    })),
  ];
  s.workCalendar.days[workdayDate(now)] = {
    entries: [
      { id: 'male-entry', userId: 'male-today' },
      { id: 'dual-entry', userId: 'dual' },
    ],
  };
  s.workCalendar.days['2026-10-02'] = {
    entries: [{ id: 'next-entry', userId: 'male-tomorrow' }],
  };
  return s;
}
const checkIn = (s, at = now) => {
  markAttendance(s, owner, 'roster-employee', 'present', at);
  return notifyAttendanceActivity(s, s.shift.employees[0], at);
};

test('남직원과 남직원 겸직 개발자의 본인 출근은 근태에 기록하고 앱·푸시 알림은 생성하지 않는다', () => {
  for (const id of ['male-today', 'dual']) {
    const s = fixture();
    const user = s.users.find((u) => u.id === id);
    const record = punchOwnAttendance(
      s,
      user,
      {
        shiftId: s.shift.id,
        revision: 0,
        command: 'in',
      },
      now,
    );
    assert.equal(ownAttendance(s, user).inAt, now);
    assert.equal(notifyAttendanceActivity(s, record, now), false);
    assert.equal(s.notices.length, 0);
    assert.equal(s.outbox.length, 0);
  }
});

test('출근 알림은 손CEO·관리자 전원·당일 남직원과 겸직 개발자에게 앱/푸시 모두 전달한다', () => {
  const s = fixture();
  checkIn(s);
  const notice = s.notices[0];
  const ids = [
    'owner',
    'manager-present',
    'manager-pending',
    'manager-left',
    'manager-off',
    'male-today',
    'dual',
  ];
  assert.deepEqual(notice.userIds, ids);
  assert.deepEqual(
    s.outbox.map((j) => j.subscriptionId),
    ids,
  );
  assert.equal(notice.kind, 'attendance-activity');
  assert.equal(notice.body, '민주 출근 처리 · 출근 2명');
  for (const u of s.users)
    assert.equal(
      relevantNotice(s, notice, u.id, now),
      ids.includes(u.id),
      u.id,
    );
});
test('출근 알림은 동일 출근 기록을 두 번 발송하지 않고 다시 출근할 때 새 기록을 알린다', () => {
  const s = fixture();
  checkIn(s);
  assert.equal(checkIn(s, now + 1000), false);
  assert.equal(s.notices.length, 1);
  markAttendance(s, owner, 'roster-employee', 'left', now + 2000);
  assert.equal(
    notifyAttendanceActivity(s, s.shift.employees[0], now + 2000),
    false,
  );
  assert.equal(checkIn(s, now + 3000), true);
  assert.equal(s.notices.length, 2);
  assert.notEqual(s.notices[0].id, s.notices[1].id);
});
test('스케줄 제외·영업 종료·비활성화·직급 변경 후에는 대기 중인 출근 알림도 차단한다', () => {
  for (const change of [
    (s) => {
      s.workCalendar.days[workdayDate(now)].entries = [];
    },
    (s) => {
      s.workCalendar.closedDates[workdayDate(now)] = true;
    },
    (s) => {
      s.users.find((u) => u.id === 'male-today').disabled = true;
    },
    (s) => {
      s.users.find((u) => u.id === 'male-today').role = 'employee';
    },
  ]) {
    const s = fixture();
    checkIn(s);
    change(s);
    assert.equal(relevantNotice(s, s.notices[0], 'male-today', now), false);
  }
  const s = fixture();
  checkIn(s);
  s.shift = newShift(now + 86400000);
  for (const u of s.users)
    assert.equal(relevantNotice(s, s.notices[0], u.id, now + 86400000), false);
});
test('정오 전에는 전날 근무 남직원만 수신하고 정오 이후에는 다음 영업일 기준으로 판정한다', () => {
  const s = fixture();
  checkIn(s);
  const notice = s.notices[0];
  assert.equal(
    relevantNotice(
      s,
      notice,
      'male-today',
      Date.parse('2026-10-02T11:59:00+09:00'),
    ),
    true,
  );
  assert.equal(
    relevantNotice(
      s,
      notice,
      'male-today',
      Date.parse('2026-10-02T12:00:00+09:00'),
    ),
    false,
  );
  assert.equal(relevantNotice(s, notice, 'male-tomorrow', now), false);
});
test('테이블 활성화 알림은 기존 손CEO 전용 범위를 유지한다', () => {
  const s = fixture();
  notifyOwnerActivity(s, '4번 테이블 활성화', now);
  assert.deepEqual(s.notices[0].userIds, ['owner']);
  assert.equal(relevantNotice(s, s.notices[0], 'manager-present', now), false);
});
