import test from 'node:test';
import assert from 'node:assert/strict';
import {
  saveReservation,
  removeReservation,
  reservationSnapshot,
} from '../../domain/reservations/reservations.mjs';
const manager = { id: 'manager', name: '관리', role: 'manager' };
const booking = (extras = {}) => ({
  id: crypto.randomUUID(),
  revision: 0,
  date: '2026-09-15',
  time: '19:30',
  tableId: 1,
  name: '예약검증',
  guests: 2,
  phone: '010-1234-5678',
  memo: '요청 메모',
  ...extras,
});
test('직원·신입에게는 서버 예약 목록을 제공하지 않는다', () => {
  const s = {};
  saveReservation(s, manager, booking());
  for (const role of ['employee', 'newcomer'])
    assert.deepEqual(reservationSnapshot(s, { role }), []);
  assert.deepEqual(
    reservationSnapshot(s, { role: 'manager', disabled: true }),
    [],
  );
  for (const role of ['manager', 'owner', 'male_staff', 'developer'])
    assert.equal(reservationSnapshot(s, { role }).length, 1);
});
test('예약은 모든 필드를 보존하고 동일 테이블에 여러 시간을 저장한다', () => {
  const s = {};
  const a = booking();
  saveReservation(s, manager, a, 1000);
  saveReservation(s, manager, booking({ time: '20:00' }), 2000);
  const view = reservationSnapshot(s, manager);
  assert.equal(view.length, 2);
  assert.equal(view[0].phone, '01012345678');
  assert.equal(view[0].memo, '요청 메모');
  assert.ok(!JSON.stringify(view).includes('updatedBy'));
});
test('동일 생성 요청 재시도는 중복 예약 없이 성공하고 다른 내용은 덮지 않는다', () => {
  const s = {},
    b = booking();
  saveReservation(s, manager, b);
  saveReservation(s, manager, b);
  assert.equal(s.reservations.length, 1);
  assert.equal(s.reservations[0].revision, 1);
  assert.throws(() => saveReservation(s, manager, { ...b, guests: 4 }));
});
test('관리자 이상만 등록·수정·삭제 가능하다', () => {
  for (const role of ['employee', 'newcomer']) {
    const s = {};
    assert.throws(() => saveReservation(s, { id: role, role }, booking()));
    assert.throws(() =>
      removeReservation(s, { id: role, role }, { id: 'some' }),
    );
  }
  for (const role of ['manager', 'developer', 'owner']) {
    const s = {};
    const b = booking();
    saveReservation(s, { ...manager, role }, b);
    removeReservation(s, { ...manager, role }, { id: b.id, revision: 1 });
    assert.equal(s.reservations.length, 0);
  }
});
test('수정 충돌·삭제한 예약 복원 요청을 거부한다', () => {
  const s = {},
    b = booking();
  saveReservation(s, manager, b);
  saveReservation(s, manager, { ...b, revision: 1, guests: 4 });
  assert.throws(() =>
    saveReservation(s, manager, { ...b, revision: 1, name: '덮어쓰기' }),
  );
  assert.throws(() => removeReservation(s, manager, { id: b.id, revision: 1 }));
  removeReservation(s, manager, { id: b.id, revision: 2 });
  assert.throws(() => saveReservation(s, manager, { ...b, revision: 2 }));
});
test('7개 테이블만 허용하고 날짜·시간·인원·전화번호를 검사한다', () => {
  for (const extras of [
    { tableId: 5 },
    { tableId: 6 },
    { tableId: 0 },
    { date: '2026-02-30' },
    { date: '2026-99-01' },
    { time: '24:00' },
    { guests: 0 },
    { guests: 1.5 },
    { phone: 'wrong' },
    { name: '' },
  ])
    assert.throws(
      () => saveReservation({}, manager, booking(extras)),
      JSON.stringify(extras),
    );
  for (const id of [1, 2, 3, 4, 7, 8, 9])
    assert.equal(
      saveReservation(
        {},
        manager,
        booking({ tableId: id, phone: '', memo: '' }),
      ).tableId,
      id,
    );
});
