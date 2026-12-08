import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCustomerSuggestionIndex,
  searchCustomerSuggestions,
} from '../../domain/customers/customer-suggestions.mjs';

const reservation = (name, phone, date = '2026-10-01', guests = 2) => ({
  name,
  phone,
  date,
  guests,
  time: '18:00',
  memo: '내부 메모',
});

test('추천 검색은 입력을 바꿔도 방문순·최근순·6명 제한과 번호 검색을 유지한다', () => {
  const reservations = [
    reservation('단골', '010-1111-2222', '2026-09-01'),
    reservation('단골', '01011112222', '2026-10-01', 4),
    ...Array.from({ length: 8 }, (_, i) =>
      reservation(`손님${i}`, `0100000000${i}`),
    ),
  ];
  const index = createCustomerSuggestionIndex(reservations, [
    { name: 'Ａｌｅｘ', phone: '+821012345678' },
  ]);
  const before = structuredClone(index);
  assert.equal(searchCustomerSuggestions(index).length, 6);
  assert.equal(searchCustomerSuggestions(index)[0].name, '단골');
  assert.equal(searchCustomerSuggestions(index, ' 단골 ')[0].guests, 4);
  assert.equal(searchCustomerSuggestions(index, '1111-2222')[0].count, 2);
  assert.equal(
    searchCustomerSuggestions(index, 'alex')[0].phone,
    '01012345678',
  );
  assert.equal(searchCustomerSuggestions(index, '손님7')[0].name, '손님7');
  assert.deepEqual(searchCustomerSuggestions(index, '없는손님'), []);
  assert.equal(searchCustomerSuggestions(index)[0].memo, undefined);
  assert.deepEqual(index, before);
});

test('예약 정보 변경 후 새 검색 인덱스에는 변경된 고객·번호·인원이 반영된다', () => {
  const oldIndex = createCustomerSuggestionIndex([
    reservation('이전', '01011112222'),
  ]);
  const newIndex = createCustomerSuggestionIndex([
    reservation('변경', '01033334444', '2026-10-02', 5),
  ]);
  assert.deepEqual(searchCustomerSuggestions(newIndex, '이전'), []);
  assert.deepEqual(searchCustomerSuggestions(newIndex, '11112222'), []);
  assert.equal(searchCustomerSuggestions(newIndex, '33334444')[0].guests, 5);
  assert.equal(searchCustomerSuggestions(oldIndex, '이전')[0].name, '이전');
});
