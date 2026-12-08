import test from 'node:test';
import assert from 'node:assert/strict';
import {
  importCustomers,
  findCustomers,
  importStatus,
} from '../../domain/customers/customers.mjs';
const row = (name, phone, sourceRow = 1) => ({
  name,
  phone,
  sourceRow,
  sourceSheet: 'Sheet1',
});
const payload = (customers) => ({
  source: 'test.xlsx',
  sourceSha256: 'a'.repeat(64),
  customers,
  issues: [],
  sourceDuplicates: 0,
});
test('고객 import는 예약·문자·직원 데이터를 변경하지 않는다', () => {
  const s = {
    reservations: [{ id: 'existing' }],
    users: [{ id: 'staff' }],
    customerMessages: { config: { enabled: false } },
  };
  const original = structuredClone(s);
  const result = importCustomers(
    s,
    payload([row('고객', '01012345678')]),
    'first',
  );
  assert.equal(result.added, 1);
  for (const key of Object.keys(original))
    assert.deepEqual(s[key], original[key]);
  assert.ok(!('smsEnabled' in s.customers[0]));
});
test('재실행은 중복을 만들지 않고 같은 번호의 다른 이름은 보존한다', () => {
  const s = {};
  const p = payload([
    row('고객', '01012345678'),
    row('고객', '01012345678', 2),
    row('다른이름', '01012345678', 3),
  ]);
  assert.equal(importCustomers(s, p, 'first').added, 2);
  assert.equal(importCustomers(s, p, 'first').alreadyImported, true);
  assert.equal(importCustomers(s, p, 'second').added, 0);
  assert.equal(s.customers.length, 2);
  assert.equal(importStatus(s, 'first').storedFromImport, 2);
});
test('연락처 확인 대상은 별도로 보관하고 예약 검색에 섞지 않는다', () => {
  const s = {};
  const p = payload([row('정상', '01012345678')]);
  p.issues = [{ row: 3, sheet: 'Sheet1', name: '확인대상', phone: '' }];
  importCustomers(s, p, 'first');
  assert.equal(importStatus(s, 'first').storedReview, 1);
  assert.equal(findCustomers(s, '확인대상').length, 0);
});
test('이름·번호 검색은 예약 이력과 고객 명단을 합치되 방문 이력을 만들지 않는다', () => {
  const s = { reservations: [] };
  importCustomers(s, payload([row('단골', '01012345678')]), 'first');
  assert.equal(findCustomers(s, '1234')[0].count, 0);
  assert.equal(findCustomers(s, '단골')[0].guests, undefined);
  s.reservations.push({
    name: '단골',
    phone: '+821012345678',
    date: '2026-09-20',
    time: '18:00',
    guests: 3,
  });
  const list = findCustomers(s, '단골');
  assert.equal(list.length, 1);
  assert.equal(list[0].count, 1);
  assert.equal(list[0].guests, 3);
});
test('잘못된 전화번호는 임의 수정하지 않고 import를 거부한다', () => {
  assert.throws(() =>
    importCustomers({}, payload([row('고객', '123456789012')]), 'bad'),
  );
});
