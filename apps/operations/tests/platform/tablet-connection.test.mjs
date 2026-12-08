import test from 'node:test';
import assert from 'node:assert/strict';
import { startTabletConnectionChecks } from '../../domain/platform/tablet-connection.mjs';

test('태블릿은 5분마다 재연결하며 타이머 해제 후에는 실행하지 않는다', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let calls = 0;
  const connection = startTabletConnectionChecks({
    getUser: () => ({ role: 'tablet' }),
    isVisible: () => true,
    reconnect: () => calls++,
  });
  t.mock.timers.tick(299999);
  assert.equal(calls, 0);
  t.mock.timers.tick(1);
  assert.equal(calls, 1);
  t.mock.timers.tick(300000);
  assert.equal(calls, 2);
  connection.stop();
  t.mock.timers.tick(300000);
  assert.equal(calls, 2);
});

test('절전 중 요청을 쌓지 않고 복귀·온라인 이벤트에서 즉시 동기화한다', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let visible = false,
    calls = 0;
  const connection = startTabletConnectionChecks({
    getUser: () => ({ role: 'tablet' }),
    isVisible: () => visible,
    reconnect: () => calls++,
  });
  t.mock.timers.tick(900000);
  assert.equal(calls, 0);
  assert.equal(connection.check(), false);
  visible = true;
  assert.equal(connection.check(), true);
  assert.equal(calls, 1);
  connection.stop();
});

test('현재 계정 권한을 매번 확인해 로그아웃·등급 변경 후에는 태블릿 재연결을 중지한다', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let user = { role: 'tablet' },
    calls = 0;
  const connection = startTabletConnectionChecks({
    getUser: () => user,
    isVisible: () => true,
    reconnect: () => calls++,
  });
  assert.equal(connection.check(), true);
  for (const next of [
    null,
    { role: 'manager' },
    { role: 'owner' },
    { role: 'developer' },
    { role: 'employee' },
    { role: 'newcomer' },
    { role: 'tablet', disabled: true },
  ]) {
    user = next;
    assert.equal(connection.check(), false);
    t.mock.timers.tick(300000);
  }
  assert.equal(calls, 1);
  user = { role: 'tablet' };
  t.mock.timers.tick(300000);
  assert.equal(calls, 2);
  connection.stop();
});
