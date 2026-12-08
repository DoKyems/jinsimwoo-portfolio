import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newShift,
  tableIds,
  normalizeShift,
  moveEmployee,
  assignmentId,
  setAttendance,
  setTable,
  recordTime,
} from '../../domain/assignments/rotation.mjs';
const base = () => {
  const s = newShift(1000);
  s.employees = ['a', 'b', 'c', 'd'].map((id) => ({
    id,
    name: id,
    attendance: 'present',
    fixedTable: null,
    blockedTables: [],
  }));
  setTable(s, 1, { active: true, capacity: 2 });
  setTable(s, 2, { active: true, capacity: 1 });
  s.assignments = { 1: ['a'], 2: ['b'] };
  s.waiting = ['c', 'd'];
  s.running = true;
  s.nextAt = 1801000;
  return s;
};
test('테이블 5·6 제거 시 출근·시간 기록을 보존하고 대기로 이동', () => {
  const s = base();
  s.tables = [1, 2, 3, 4, 5, 6, 7].map((id) => ({
    id,
    active: id === 5,
    capacity: id === 5 ? 2 : 0,
  }));
  s.assignments = { 5: ['a', 'b'] };
  s.waiting = ['c', 'd'];
  s.employees[0].fixedTable = 5;
  s.employees[1].blockedTables = [5, 7];
  normalizeShift(s, 601000);
  assert.deepEqual(
    s.tables.map((t) => t.id),
    tableIds,
  );
  assert.equal(s.tables.find((t) => t.id === 8).active, false);
  assert.deepEqual(s.waiting, ['a', 'b', 'c', 'd']);
  assert.equal(s.employees[0].fixedTable, null);
  assert.deepEqual(s.employees[1].blockedTables, [7]);
  assert.equal(s.statistics.a.tables[5], 10);
  assert.equal(s.statistics.c.rest, 10);
  assert.equal(s.nextAt, 1801000);
  const revision = assignmentId(s);
  normalizeShift(s, 602000);
  assert.equal(assignmentId(s), revision);
});
test('드래그 이동은 이전 테이블 시간을 기록하고 교체 타이머를 유지', () => {
  const s = base(),
    before = assignmentId(s);
  moveEmployee(s, 'c', 1, null, null, 601000);
  assert.deepEqual(s.assignments[1], ['a', 'c']);
  assert.deepEqual(s.waiting, ['d']);
  assert.equal(s.statistics.c.rest, 10);
  assert.equal(s.statistics.a.work, 10);
  assert.equal(s.nextAt, 1801000);
  assert.notEqual(assignmentId(s), before);
  moveEmployee(s, 'a', null, null, 1, 901000);
  assert.equal(s.statistics.a.work, 15);
  assert.deepEqual(s.waiting, ['a', 'd']);
});
test('만석 이동은 교체 대상이 필요하며 과거 고정·금지 설정은 이동을 막지 않는다', () => {
  const s = base();
  assert.throws(() => moveEmployee(s, 'c', 2, null, null), /정원/);
  s.employees[1].fixedTable = 2;
  s.employees[1].blockedTables = [1];
  s.employees[0].blockedTables = [2];
  moveEmployee(s, 'a', 2, 'b', 1, 2000);
  assert.deepEqual(s.assignments[1], ['b']);
  assert.deepEqual(s.assignments[2], ['a']);
  moveEmployee(s, 'c', 2, 'a', null, 3000);
  assert.deepEqual(s.assignments[2], ['c']);
  assert.ok(s.waiting.includes('a'));
});
test('다른 기기의 이동·퇴근 후 오래된 드래그 요청을 거부', () => {
  const s = base();
  moveEmployee(s, 'a', null, null, 1, 2000);
  assert.throws(() => moveEmployee(s, 'a', 1, null, 1, 3000), /배정이 변경/);
  setAttendance(s, 'b', 'left', 3000);
  assert.throws(() => moveEmployee(s, 'b', 1, null, 2, 4000), /출근/);
  assert.throws(() => moveEmployee(s, 'c', 8, null, null, 4000), /활성/);
});
test('교체 시각이 지난 상태에서 테이블을 갱신해도 근무 시간을 중복 계산하지 않는다', () => {
  const s = base();
  s.tables = [1, 2, 3, 4, 5, 6, 7].map((id) => ({
    id,
    active: id === 1,
    capacity: id === 1 ? 1 : 0,
  }));
  s.assignments = { 1: ['a'] };
  s.waiting = ['b', 'c', 'd'];
  normalizeShift(s, 1806000);
  recordTime(s, 1806000);
  assert.equal(
    Math.round((s.statistics.a.work + s.statistics.a.rest) * 60000),
    1805000,
  );
});
