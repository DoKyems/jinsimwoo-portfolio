import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reservationDayTotals,
  reservationMonthDays,
  shiftReservationMonth,
} from '../../domain/reservations/reservation-calendar.mjs';
import * as reservationCalendar from '../../domain/reservations/reservation-calendar.mjs';

test('일별 예약 보기는 여러 테이블 예약을 각 테이블에 표시하고 건수와 인원은 한 번만 센다', () => {
  assert.equal(typeof reservationCalendar.dailyReservationView, 'function');
  const reservations = [
    {
      id: 'shared',
      date: '2026-10-05',
      time: '19:00',
      name: '민주',
      guests: 6,
      tableIds: [4, 3, 4],
    },
    {
      id: 'early',
      date: '2026-10-05',
      time: '18:00',
      name: '나래',
      guests: 2,
      tableId: 4,
    },
    {
      id: 'shared',
      date: '2026-10-05',
      time: '19:00',
      name: '민주',
      guests: 6,
      tableIds: [4, 3],
    },
    {
      id: 'tomorrow',
      date: '2026-10-06',
      time: '18:00',
      name: '다솜',
      guests: 8,
      tableId: 7,
    },
  ];
  const original = structuredClone(reservations);
  const view = reservationCalendar.dailyReservationView(
    reservations,
    '2026-10-05',
  );
  assert.deepEqual(
    view.bookings.map((r) => r.id),
    ['early', 'shared'],
  );
  assert.deepEqual(
    view.byTable[4].map((r) => r.id),
    ['early', 'shared'],
  );
  assert.deepEqual(
    view.byTable[3].map((r) => r.id),
    ['shared'],
  );
  assert.deepEqual(view.byTable[7], []);
  assert.equal(view.guests, 8);
  assert.deepEqual(reservations, original);
});

test('일별 예약 보기는 기존 단일 테이블 데이터와 같은 시간의 이름 정렬을 유지한다', () => {
  assert.equal(typeof reservationCalendar.dailyReservationView, 'function');
  const view = reservationCalendar.dailyReservationView(
    [
      {
        id: 'b',
        date: '2026-10-05',
        time: '18:00',
        name: '하늘',
        guests: 4,
        tableId: 9,
      },
      {
        id: 'a',
        date: '2026-10-05',
        time: '18:00',
        name: '가람',
        guests: 3,
        tableId: 9,
      },
      {
        id: 'c',
        date: '2026-10-05',
        time: '20:00',
        name: '나래',
        guests: 2,
        tableIds: [5, 6, 7],
      },
    ],
    '2026-10-05',
  );
  assert.deepEqual(
    view.byTable[9].map((r) => r.id),
    ['a', 'b'],
  );
  assert.deepEqual(
    view.byTable[7].map((r) => r.id),
    ['c'],
  );
  assert.equal(view.byTable[5], undefined);
  assert.equal(view.guests, 9);
});

test('예약 없는 날짜와 비정상 인원수는 잘못된 합계나 잔여 예약을 표시하지 않는다', () => {
  assert.equal(typeof reservationCalendar.dailyReservationView, 'function');
  const reservations = [
    {
      id: 'a',
      date: '2026-10-05',
      time: '18:00',
      name: '가람',
      guests: -1,
      tableId: 4,
    },
    {
      id: 'b',
      date: '2026-10-05',
      time: '19:00',
      name: '나래',
      guests: null,
      tableId: 4,
    },
  ];
  const empty = reservationCalendar.dailyReservationView(
    reservations,
    '2026-10-06',
  );
  assert.deepEqual(empty.bookings, []);
  assert.deepEqual(empty.byTable[4], []);
  assert.equal(empty.guests, 0);
  assert.equal(
    reservationCalendar.dailyReservationView(reservations, '2026-10-05').guests,
    0,
  );
});

test('월간 예약 건수와 인원은 여러 테이블을 쓰는 예약도 한 번만 합산한다', () => {
  const shared = {
    id: 'multi',
    date: '2026-10-02',
    guests: 8,
    tableIds: [4, 3],
  };
  assert.deepEqual(
    reservationDayTotals([
      shared,
      { ...shared },
      { id: 'single', date: '2026-10-02', guests: 2, tableId: 7 },
      { id: 'other', date: '2026-11-02', guests: 3 },
    ]),
    {
      '2026-10-02': { count: 2, guests: 10 },
      '2026-11-02': { count: 1, guests: 3 },
    },
  );
  assert.deepEqual(reservationDayTotals([]), {});
});
test('달력은 일요일부터 토요일까지 실제 필요한 4·5·6주를 표시한다', () => {
  for (const [month, length, first, last] of [
    ['2026-02', 28, '2026-02-01', '2026-02-28'],
    ['2026-10', 35, '2026-09-27', '2026-10-31'],
    ['2026-08', 42, '2026-07-26', '2026-09-05'],
    ['2028-02', 35, '2028-01-30', '2028-03-04'],
  ]) {
    const days = reservationMonthDays(month);
    assert.equal(days.length, length);
    assert.equal(days[0], first);
    assert.equal(days.at(-1), last);
    assert.equal(new Set(days).size, length);
  }
  assert.ok(reservationMonthDays('2028-02').includes('2028-02-29'));
});
test('이전·다음 달 이동은 연도가 바뀌어도 올바르다', () => {
  assert.equal(shiftReservationMonth('2026-01', -1), '2025-12');
  assert.equal(shiftReservationMonth('2026-12', 1), '2027-01');
});
