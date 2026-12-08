import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPhoneInput,
  editPhoneInput,
  phoneDigits,
} from '../../domain/platform/phone-input.mjs';
test('연락처에서 가져온 국제 번호를 자르지 않고 보존한다', () => {
  assert.equal(formatPhoneInput('+44 7911 123456', false), '+447911123456');
  assert.equal(editPhoneInput('', '+44 7911 123456').value, '+447911123456');
});
test('010과 가운데 네 자리를 입력하면 하이픈을 자동으로 붙인다', () => {
  let value = '';
  const steps = [];
  for (const digit of '01012345678') {
    const raw = value + digit;
    const next = editPhoneInput(value, raw, raw.length, 'insertText');
    value = next.value;
    steps.push(value);
    assert.equal(next.caret, value.length);
  }
  assert.equal(steps[2], '010-');
  assert.equal(steps[6], '010-1234-');
  assert.equal(value, '010-1234-5678');
});
test('숫자·하이픈·국가번호로 붙여넣어도 같은 번호로 표시한다', () => {
  for (const phone of [
    '01012345678',
    '010-1234-5678',
    '+82 10 1234 5678',
    '0082 10 1234 5678',
  ]) {
    assert.equal(formatPhoneInput(phone), '010-1234-5678');
    assert.equal(phoneDigits(phone), '01012345678');
  }
  assert.equal(formatPhoneInput('0212345678', false), '02-1234-5678');
  assert.equal(formatPhoneInput('0311234567', false), '031-123-4567');
});
test('하이픈 경계에서도 지우기 키가 막히지 않는다', () => {
  assert.deepEqual(editPhoneInput('010-', '010', 3, 'deleteContentBackward'), {
    value: '01',
    caret: 2,
  });
  assert.deepEqual(
    editPhoneInput('010-1234-', '010-1234', 8, 'deleteContentBackward'),
    { value: '010-123', caret: 7 },
  );
  assert.equal(
    editPhoneInput('010-1', '010-', 4, 'deleteContentBackward').value,
    '010',
  );
});
test('중간 숫자를 수정하면 커서를 입력한 위치에 유지한다', () => {
  const edited = editPhoneInput(
    '010-1234-5678',
    '010-19234-5678',
    6,
    'insertText',
  );
  assert.equal(edited.value, '010-1923-4567');
  assert.equal(edited.caret, 6);
  const deleting = editPhoneInput(
    '010-1234-5678',
    '010-134-5678',
    5,
    'deleteContentBackward',
  );
  assert.equal(deleting.value, '010-1345-678');
  assert.equal(deleting.caret, 5);
});
test('전체 삭제와 입력 완료 후 불필요한 마지막 하이픈 정리를 지원한다', () => {
  assert.deepEqual(
    editPhoneInput('010-1234-5678', '', 0, 'deleteContentBackward'),
    { value: '', caret: 0 },
  );
  assert.equal(formatPhoneInput('010-', false), '010');
  assert.equal(formatPhoneInput('', false), '');
});
