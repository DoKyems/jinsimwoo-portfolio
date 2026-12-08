import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sessionCookie,
  sessionExpiry,
  AUTO_LOGIN_SECONDS,
  SESSION_SECONDS,
} from '../../domain/accounts/sessions.mjs';
test('자동 로그인은 90일, 일반 로그인은 12시간 서버 만료를 사용한다', () => {
  assert.equal(sessionExpiry(true, 1000), 1000 + 90 * 86400000);
  assert.equal(sessionExpiry(false, 1000), 1000 + 12 * 3600000);
  assert.ok(AUTO_LOGIN_SECONDS > SESSION_SECONDS);
});
test('자동 로그인 쿠키는 기기 재시작에도 유지되고 자바스크립트로 읽을 수 없다', () => {
  const value = sessionCookie('opaque-token', true, true);
  assert.match(value, /Max-Age=7776000/);
  assert.match(value, /HttpOnly/);
  assert.match(value, /SameSite=Lax/);
  assert.match(value, /; Secure$/);
  assert.ok(!value.includes('Domain='));
});
test('자동 로그인 해제 쿠키에는 영구 저장 기간을 넣지 않는다', () => {
  const value = sessionCookie('opaque-token', false, true);
  assert.ok(!value.includes('Max-Age'));
  assert.ok(!value.includes('Expires'));
  assert.match(value, /HttpOnly/);
  assert.ok(!sessionCookie('local', true, false).includes('Secure'));
});
