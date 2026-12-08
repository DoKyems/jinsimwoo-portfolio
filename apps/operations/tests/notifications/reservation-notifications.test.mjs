import test from 'node:test';
import assert from 'node:assert/strict';
import { saveReservation, removeReservation } from '../../domain/reservations/reservations.mjs';
import { notifyReservationChange } from '../../domain/notifications/reservation-notifications.mjs';
import { relevantNotice } from '../../domain/notifications/notifications.mjs';
import { newShift } from '../../domain/assignments/rotation.mjs';
import { receivesReservationNotice } from '../../domain/notifications/reservation-audience.mjs';

const now = Date.now();
const actor = { id: 'owner', name: '손CEO', role: 'owner' };
const input = {
  id: 'booking-test',
  revision: 0,
  date: '2026-10-20',
  time: '18:30',
  tableId: 1,
  guests: 2,
  name: '테스트',
  phone: '01012345678',
  memo: '',
  smsEnabled: false,
};
function fixture() {
  const users = [
    actor,
    ...[
      'manager',
      'manager',
      'manager',
      'manager',
      'employee',
      'newcomer',
      'male_staff',
      'developer',
    ].map((role, i) => ({ id: `user-${i}`, role, name: `직원${i}` })),
    { id: 'disabled', role: 'manager', disabled: true },
  ];
  const s = {
    users,
    shift: newShift(now),
    reservations: [],
    notices: [],
    outbox: [],
    sessions: [],
    subscriptions: [],
  };
  for (const u of users) {
    s.sessions.push({ userId: u.id, hash: u.id, expiresAt: now + 3600000 });
    s.subscriptions.push({ id: u.id, userId: u.id, sessionHash: u.id });
  }
  s.shift.employees = ['present', 'pending', 'left'].map((attendance, i) => ({
    id: `employee-${i}`,
    userId: `user-${i}`,
    name: `직원${i}`,
    attendance,
  }));
  return s;
}

test('신규 예약은 출근·미출근·퇴근·명단 밖 관리자 전원에게 알림', () => {
  const s = fixture();
  saveReservation(s, actor, input, now);
  assert.equal(s.notices.length, 1);
  assert.deepEqual(s.notices[0].userIds, [
    'owner',
    'user-0',
    'user-1',
    'user-2',
    'user-3',
  ]);
  assert.deepEqual(
    s.outbox.map((j) => j.subscriptionId),
    s.notices[0].userIds,
  );
  assert.equal(s.notices[0].title, '진심우 · 예약 등록');
  assert.match(s.notices[0].body, /10\/20 18:30 · 1번 · 테스트님 · 2명/);
  for (const id of s.notices[0].userIds)
    assert.equal(relevantNotice(s, s.notices[0], id), true);
  for (const id of ['user-4', 'user-5', 'user-6', 'user-7', 'disabled'])
    assert.equal(relevantNotice(s, s.notices[0], id), false);
});

test('테이블·날짜·시간·인원·예약정보·문자 설정 변경과 취소를 모두 알린다', () => {
  const s = fixture();
  saveReservation(s, actor, input, now);
  for (const [key, value, expected] of [
    ['tableId', 4, '테이블 1번 → 4번'],
    ['date', '2026-10-21', '날짜 10/20 → 10/21'],
    ['time', '19:30', '시간 18:30 → 19:30'],
    ['guests', 4, '인원 2명 → 4명'],
    ['name', '변경', '예약자 테스트님 → 변경님'],
    ['phone', '01087654321', '전화번호 변경'],
    ['memo', '내부 요청 사항', '메모 변경'],
    ['smsEnabled', true, '고객 안내 문자 켜짐'],
  ]) {
    saveReservation(
      s,
      actor,
      {
        ...s.reservations[0],
        [key]: value,
        ...(key === 'tableId' ? { tableIds: [value] } : {}),
      },
      now + 1,
    );
    assert.equal(s.notices.at(-1).title, '진심우 · 예약 변경');
    assert.ok(s.notices.at(-1).body.includes(expected));
  }
  removeReservation(s, actor, { id: input.id, revision: 9 }, now + 2);
  assert.equal(s.notices.at(-1).title, '진심우 · 예약 취소');
  assert.equal(s.notices.length, 10);
  assert.equal(new Set(s.outbox.map((j) => j.eventId)).size, 10);
  assert.equal(relevantNotice(s, s.notices.at(-1), 'user-3'), true);
  assert.ok(!JSON.stringify(s.notices).includes('01087654321'));
  assert.ok(!JSON.stringify(s.notices).includes('내부 요청 사항'));
});

test('등록 재시도·같은 내용 저장·동일 이벤트 재처리는 알림을 중복 생성하지 않는다', () => {
  const s = fixture();
  saveReservation(s, actor, input, now);
  saveReservation(s, actor, input, now + 1);
  notifyReservationChange(s, null, s.reservations[0], now + 2);
  saveReservation(s, actor, { ...s.reservations[0] }, now + 3);
  assert.equal(s.notices.length, 1);
  assert.equal(s.outbox.length, 5);
  assert.throws(() =>
    saveReservation(s, actor, { ...input, revision: 1, guests: 9 }, now + 4),
  );
  assert.equal(s.notices.length, 1);
});

test('다른 예약·후속 수정에도 이전 알림을 유지하고 권한 해제 시 발송을 막는다', () => {
  const s = fixture();
  saveReservation(s, actor, input, now);
  const notice = s.notices[0];
  saveReservation(
    s,
    actor,
    { ...s.reservations[0], tableId: 7, tableIds: [7] },
    now + 1,
  );
  saveReservation(s, actor, { ...input, id: 'booking-next' }, now + 2);
  assert.equal(relevantNotice(s, notice, 'user-2'), true);
  s.users.find((u) => u.id === 'user-2').role = 'employee';
  assert.equal(relevantNotice(s, notice, 'user-2'), false);
  s.users.find((u) => u.id === 'user-3').disabled = true;
  assert.equal(relevantNotice(s, notice, 'user-3'), false);
});

test('알림 기기가 없는 관리자도 앱 알림을 받고 만료된 기기는 제외한다', () => {
  const s = fixture();
  s.sessions.find((x) => x.userId === 'user-3').expiresAt = now - 1;
  s.subscriptions = s.subscriptions.filter((x) => x.userId !== 'user-2');
  saveReservation(s, actor, input, now);
  assert.equal(s.notices[0].userIds.length, 5);
  assert.deepEqual(
    s.outbox.map((j) => j.subscriptionId),
    ['owner', 'user-0', 'user-1'],
  );
});

test('기존 예약 조회나 링크 보충은 예약 알림을 소급 생성하지 않는다', () => {
  const s = fixture();
  s.reservations.push({ ...input, revision: 1 });
  assert.equal(s.notices.length, 0);
  saveReservation(s, actor, { ...s.reservations[0] }, now);
  assert.equal(s.notices.length, 0);
});

test('사장님과 해당 근무일 남직원에게 알리고 남직원 일정 해제는 발송 전에 재확인한다', () => {
  const s = fixture();
  const at = Date.parse('2026-10-20T19:00:00+09:00');
  s.workCalendar = {
    days: {
      '2026-10-20': { entries: [{ id: 'entry-male', userId: 'user-6' }] },
    },
    closedDates: {},
  };
  saveReservation(s, actor, input, at);
  assert.ok(s.notices[0].userIds.includes('owner'));
  assert.ok(s.notices[0].userIds.includes('user-6'));
  assert.equal(relevantNotice(s, s.notices[0], 'user-6', at), true);
  s.workCalendar.days['2026-10-20'].entries = [];
  assert.equal(relevantNotice(s, s.notices[0], 'user-6', at), false);
});

test('남직원 예약 알림은 예약 날짜가 아니라 현재 근무일을 사용하며 정오에 바뀐다', () => {
  const s = fixture(),
    male = s.users.find((u) => u.role === 'male_staff');
  s.workCalendar = {
    days: {
      '2026-10-20': { entries: [{ id: 'entry-male', userId: male.id }] },
    },
    closedDates: {},
  };
  assert.equal(
    receivesReservationNotice(s, male, Date.parse('2026-10-21T11:59:59+09:00')),
    true,
  );
  assert.equal(
    receivesReservationNotice(s, male, Date.parse('2026-10-21T12:00:00+09:00')),
    false,
  );
  const at = Date.parse('2026-10-20T19:00:00+09:00');
  s.workCalendar.closedDates['2026-10-20'] = true;
  assert.equal(receivesReservationNotice(s, male, at), false);
  delete s.workCalendar.closedDates['2026-10-20'];
  male.disabled = true;
  assert.equal(receivesReservationNotice(s, male, at), false);
});
