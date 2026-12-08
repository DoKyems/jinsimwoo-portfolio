import test from 'node:test';
import assert from 'node:assert/strict';
import * as calendar from '../../domain/reservations/reservation-calendar.mjs';
import { businessDate, workdayDate } from '../../domain/assignments/rotation.mjs';

const at = (value) => Date.parse(value + '+09:00');

test('예약 기본 날짜와 캘린더 오늘은 한국 정오에만 다음 영업일로 넘어간다', () => {
  for (const [time, expected] of [
    ['2026-10-07T23:59:59.999', '2026-10-07'],
    ['2026-10-08T00:00:00.000', '2026-10-07'],
    ['2026-10-08T11:59:59.999', '2026-10-07'],
    ['2026-10-08T12:00:00.000', '2026-10-08'],
    ['2027-01-01T00:00:00.000', '2026-12-31'],
    ['2027-01-01T12:00:00.000', '2027-01-01'],
    ['2028-03-01T11:59:59.999', '2028-02-29'],
  ]) {
    assert.equal(calendar.reservationDisplayDate(at(time)), expected, time);
    assert.equal(
      calendar.reservationDisplayDate(at(time)),
      workdayDate(at(time)),
    );
  }
});

test('켜둔 오늘 화면은 정오 및 장시간 복귀 후 전환되고 직접 조회한 날짜는 유지한다', () => {
  const selection = '2026-10-15';
  for (const time of [
    '2026-10-08T11:59:59',
    '2026-10-08T12:00:00',
    '2026-10-10T15:00:00',
  ]) {
    assert.equal(
      calendar.reservationDisplayDate(at(time), selection),
      selection,
    );
    assert.equal(
      calendar.reservationDisplayDate(at(time), null),
      workdayDate(at(time)),
    );
  }
});

test('날짜 버튼 이동은 정오 경계와 관계없이 실제 달력에서 하루씩 이동한다', () => {
  for (const [day, delta, expected] of [
    ['2026-10-07', 1, '2026-10-08'],
    ['2026-10-08', -1, '2026-10-07'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2027-01-01', -1, '2026-12-31'],
    ['2028-03-01', -1, '2028-02-29'],
  ])
    assert.equal(calendar.shiftReservationDate(day, delta), expected);
});

test('예약 실제 날짜 및 고객 문자에 쓰는 달력 날짜는 정오 기준으로 밀리지 않는다', () => {
  const midnight = at('2026-10-08T00:00:00');
  assert.equal(businessDate(midnight), '2026-10-08');
  const reservations = [
    {
      id: 'today',
      date: '2026-10-08',
      time: '18:00',
      name: '테스트',
      guests: 2,
      tableId: 4,
    },
  ];
  assert.equal(
    calendar.dailyReservationView(
      reservations,
      calendar.reservationDisplayDate(midnight),
    ).bookings.length,
    0,
  );
  assert.equal(
    calendar.dailyReservationView(reservations, '2026-10-08').bookings.length,
    1,
  );
});
