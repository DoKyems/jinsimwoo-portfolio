import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appoint,
  revoke,
  activateManager,
  requireManager,
  requireOwner,
  publicUser,
} from '../../domain/accounts/access.mjs';
import { parseRoster } from '../../domain/attendance/roster.mjs';
test('코드 인증만으로 관리자가 될 수 없다', () => {
  const e = { role: 'employee' };
  assert.throws(() => activateManager(e, true));
});
test('손CEO 임명은 코드 없이 즉시 적용되고 코드 활성화는 폐기된다', () => {
  const owner = { id: 'o', role: 'owner' },
    e = { id: 'e', role: 'employee' };
  appoint(owner, e);
  assert.equal(e.role, 'manager');
  assert.throws(() => activateManager(e, true));
  assert.equal(e.managerInvited, undefined);
});
test('관리자는 다른 관리자를 임명하거나 해제하지 못한다', () => {
  const manager = { id: 'm', role: 'manager' },
    e = { id: 'e', role: 'manager' };
  assert.throws(() => appoint(manager, e));
  assert.throws(() => revoke(manager, e));
});
test('해제하면 관리자 기능을 즉시 사용할 수 없다', () => {
  const e = { id: 'e', role: 'manager' };
  revoke({ id: 'o', role: 'owner' }, e);
  assert.throws(() => requireManager(e));
  assert.throws(() => activateManager(e, true));
});
test('직원은 운영 및 마스터 설정을 수정하지 못한다', () => {
  assert.throws(() => requireManager({ role: 'employee' }));
  assert.throws(() => requireOwner({ role: 'manager' }));
  requireManager({ role: 'owner' });
});
test('전달되는 사용자 정보에 비밀번호 해시를 포함하지 않는다', () => {
  const value = publicUser({
    id: '1',
    name: '사장님',
    role: 'owner',
    passwordHash: 'secret',
  });
  assert.equal(value.passwordHash, undefined);
});
test('명단 텍스트를 정리하고 중복을 제거한다', () => {
  assert.deepEqual(
    parseRoster(
      '출근자 명단\n1. 김민수\n2. 이서연 17:00\n김민수\n박지훈, 최유진',
    ),
    ['김민수', '이서연', '박지훈', '최유진'],
  );
});
test('사진·직접 입력의 모든 공백을 직원 구분으로 처리한다', () => {
  assert.deepEqual(
    parseRoster(
      '2026-09-08 출근 명단\n김철수 이영희\t박민수　김민수A\n김민수B 17:00~23:00',
    ),
    ['김철수', '이영희', '박민수', '김민수A', '김민수B'],
  );
});
