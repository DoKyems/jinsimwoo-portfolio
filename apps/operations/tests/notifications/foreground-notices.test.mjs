import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as access from '../../domain/accounts/access.mjs';
import * as stateReader from '../../domain/storage/state-reader.mjs';
import * as lifetime from '../../domain/notifications/notice-lifetime.mjs';

// Exercise the actual CrewApp notification callbacks/effects without mounting
// unrelated screens or making network requests. The render boundary is before
// the network reader; state/effects follow React's dependency and commit rules.
const source = readFileSync(
  new URL('../../app/crew-app.tsx', import.meta.url),
  'utf8',
);
const prefix = source.slice(0, source.indexOf('  const refresh = async'));
const compiled = ts.transpileModule(
  prefix +
    '\nreturn { apply, childEditing, modal, setModal, setConfirmation, setNotifyDraft, setBusy };\n}',
  {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  },
).outputText;

function app() {
  const slots = [],
    storage = new Map();
  let cursor = 0,
    dirty = false,
    effects = [],
    value;
  const react = {
    useState: (initial) => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [
        slots[index],
        (next) => {
          const result = typeof next === 'function' ? next(slots[index]) : next;
          if (!Object.is(result, slots[index])) {
            slots[index] = result;
            dirty = true;
          }
        },
      ];
    },
    useRef: (initial) => {
      const index = cursor++;
      return (slots[index] ??= { current: initial });
    },
    useEffect: (effect, deps) => {
      const index = cursor++,
        previous = slots[index];
      if (
        !previous ||
        !deps ||
        deps.some((v, i) => !Object.is(v, previous[i]))
      ) {
        slots[index] = deps;
        effects.push(effect);
      }
    },
    useCallback: (callback) => callback,
    lazy: () => () => null,
  };
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require: (name) =>
      name === 'react'
        ? react
        : name === '@/domain/accounts/access.mjs'
          ? access
          : name === '@/domain/storage/state-reader.mjs'
            ? stateReader
            : name === '@/domain/notifications/notice-lifetime.mjs'
              ? lifetime
              : {},
    navigator: { userAgent: 'test' },
    document: { visibilityState: 'visible' },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    Date,
    setTimeout: () => 0,
    clearTimeout: () => {},
  });
  const settle = () => {
    for (let i = 0; i < 20; i++) {
      cursor = 0;
      dirty = false;
      effects = [];
      value = exports.default();
      for (const effect of effects) effect();
      if (!dirty) return;
    }
    throw Error('Render loop');
  };
  settle();
  return {
    get modal() {
      return value.modal;
    },
    call: (name, ...args) => {
      value[name](...args);
      settle();
    },
    seen: (userId = 'manager') =>
      JSON.parse(storage.get('jw-alerts-' + userId) || '[]'),
  };
}
const notice = (id) => ({
  id,
  at: Date.now(),
  kind: 'reservation-manager',
  title: '예약 등록',
  body: '새 예약',
});
const state = (notifications, id = 'manager') => ({
  user: { id, role: 'manager' },
  shift: { id: 'today' },
  now: Date.now(),
  notifications,
});

test('예약창을 닫으면 새 서버 응답 없이 대기 알림이 표시된다 (304 폴링)', () => {
  const ui = app();
  ui.call('childEditing', true);
  ui.call('apply', state([notice('a')]));
  assert.equal(ui.modal, null);
  assert.deepEqual(ui.seen(), []);
  ui.call('childEditing', false);
  assert.equal(ui.modal?.notice.id, 'a');
  assert.deepEqual(ui.seen(), ['a']);
});
test('동시에 도착한 예약 알림은 마지막 하나만 남기지 않고 차례로 표시한다', () => {
  const ui = app(),
    incoming = [notice('a'), notice('b')];
  ui.call('apply', state(incoming));
  assert.equal(ui.modal?.notice.id, 'a');
  ui.call('setModal', null);
  assert.equal(ui.modal?.notice.id, 'b');
  ui.call('setModal', null);
  ui.call('apply', state(incoming));
  assert.equal(ui.modal, null);
});
test('2분 지난 예약 알림은 확인할 수 있고 오래된 교체 알림은 표시하지 않는다', () => {
  const ui = app();
  const at = Date.now() - 180000;
  ui.call(
    'apply',
    state([
      { ...notice('rotation'), kind: 'rotation-manager', at },
      { ...notice('reservation'), at },
    ]),
  );
  assert.equal(ui.modal?.notice.id, 'reservation');
});
for (const [setter, blocked] of [
  ['setModal', { type: 'settings' }],
  ['setNotifyDraft', {}],
  ['setConfirmation', {}],
  ['setBusy', true],
]) {
  test(`${setter} 작업을 덮지 않고 끝난 뒤 알림을 표시한다`, () => {
    const ui = app();
    ui.call(setter, blocked);
    ui.call('apply', state([notice('a')]));
    assert.notEqual(ui.modal?.type, 'notice-alert');
    ui.call(setter, setter === 'setBusy' ? false : null);
    assert.equal(ui.modal?.notice.id, 'a');
  });
}
test('권한 변경으로 서버에서 사라진 알림과 로그아웃 전 대기 알림은 표시하지 않는다', () => {
  const ui = app();
  ui.call('childEditing', true);
  ui.call('apply', state([notice('a')]));
  ui.call('apply', state([]));
  ui.call('childEditing', false);
  assert.equal(ui.modal, null);
  ui.call('childEditing', true);
  ui.call('apply', state([notice('b')]));
  ui.call('apply', { authenticated: false });
  ui.call('childEditing', false);
  assert.equal(ui.modal, null);
});
