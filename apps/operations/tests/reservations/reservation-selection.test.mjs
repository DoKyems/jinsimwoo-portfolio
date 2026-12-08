import test from 'node:test';
import assert from 'node:assert/strict';
import * as tables from '../../domain/reservations/reservation-tables.mjs';
import {
  saveReservation,
  reservationSnapshot,
} from '../../domain/reservations/reservations.mjs';
import { dailyReservationView } from '../../domain/reservations/reservation-calendar.mjs';
import { tableIds } from '../../domain/assignments/rotation.mjs';

test('단일 테이블 선택은 시작한 테이블과 관계없이 마지막 선택으로만 저장된다', () => {
  for (const start of tableIds)
    for (const target of tableIds) {
      const next = tables.selectReservationTable(
        { tableId: start, tableIds: [start] },
        target,
        false,
      );
      assert.deepEqual(next, { tableId: target, tableIds: [target] });
    }
});
test('여러 테이블 모드에서는 누른 테이블만 추가하고 기존 선택은 유지한다', () => {
  const previous = { tableId: 4, tableIds: [4, 3] };
  assert.deepEqual(tables.selectReservationTable(previous, 7, true), {
    tableId: 4,
    tableIds: [3, 4, 7],
  });
  assert.deepEqual(previous, { tableId: 4, tableIds: [4, 3] });
});
test('선택된 테이블을 누르면 그 번호만 해제하고 나머지는 저장한다', () => {
  assert.deepEqual(
    tables.selectReservationTable({ tableId: 4, tableIds: [3, 4, 7] }, 3, true),
    { tableId: 4, tableIds: [4, 7] },
  );
  assert.deepEqual(
    tables.selectReservationTable({ tableId: 4, tableIds: [3, 4, 7] }, 4, true),
    { tableId: 3, tableIds: [3, 7] },
  );
});
test('마지막 한 테이블은 유지하며 단일 모드로 돌아오면 한 개만 남긴다', () => {
  assert.deepEqual(tables.selectReservationTable({ tableId: 4 }, 4, true), {
    tableId: 4,
    tableIds: [4],
  });
  assert.deepEqual(
    tables.selectReservationTable(
      { tableId: 4, tableIds: [3, 4, 7] },
      4,
      false,
    ),
    { tableId: 4, tableIds: [4] },
  );
});
test('화면 선택·서버 저장·재조회·각 테이블 표시가 신규 및 수정 모두 일치한다', () => {
  const actor = { id: 'manager', role: 'manager', name: '검증' };
  const store = { reservations: [], users: [] };
  let input = {
    id: 'reservation-selection',
    revision: 0,
    date: '2026-10-20',
    time: '18:00',
    name: '선택검증',
    guests: 4,
    phone: '',
    memo: '',
    smsEnabled: false,
    tableId: 4,
    tableIds: [4],
  };
  for (const [id, multiple] of [
    [3, true],
    [7, true],
    [4, true],
    [9, false],
    [1, true],
    [9, true],
  ]) {
    input = { ...input, ...tables.selectReservationTable(input, id, multiple) };
    const stored = saveReservation(
      store,
      actor,
      input,
      Date.parse('2026-10-08T18:00:00+09:00'),
    );
    const [view] = reservationSnapshot(store, actor);
    assert.deepEqual(view.tableIds, input.tableIds);
    assert.equal(view.tableId, input.tableId);
    const day = dailyReservationView([view], input.date);
    for (const table of tableIds)
      assert.equal(
        day.byTable[table].length,
        input.tableIds.includes(table) ? 1 : 0,
      );
    assert.equal(day.bookings.length, 1);
    assert.equal(day.guests, 4);
    input = { ...input, revision: stored.revision };
  }
});
