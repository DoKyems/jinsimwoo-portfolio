import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bindAudioActivation,
  createAudioActivation,
} from '../../domain/notifications/audio-activation.mjs';

function documentEvents() {
  const listeners = new Map();
  return {
    addEventListener(type, listener, options) {
      listeners.set(type, { listener, options });
    },
    removeEventListener(type, listener) {
      if (listeners.get(type)?.listener === listener) listeners.delete(type);
    },
    emit(type, properties = {}) {
      let prevented = false;
      const event = {
        type,
        isTrusted: true,
        preventDefault() {
          prevented = true;
        },
        ...properties,
      };
      listeners.get(type)?.listener(event);
      return prevented;
    },
    listeners,
  };
}

test('처음 화면에서 세로·가로 스와이프만 해도 오디오 초기화나 입력 차단이 없다', () => {
  const doc = documentEvents();
  let created = 0,
    resumed = 0;
  const audio = createAudioActivation(
    () => {
      created++;
      return {
        state: 'suspended',
        resume() {
          resumed++;
          return Promise.resolve();
        },
      };
    },
    () => true,
  );
  const stop = bindAudioActivation(doc, () => audio.unlock());
  for (let swipe = 0; swipe < 5; swipe++) {
    for (const event of [
      'pointerdown',
      'touchstart',
      'pointermove',
      'touchmove',
      'pointercancel',
      'touchend',
      'scroll',
      'wheel',
    ])
      assert.equal(doc.emit(event), false, event);
  }
  assert.equal(created, 0);
  assert.equal(resumed, 0);
  assert.equal(audio.getContext(), null);
  assert.equal(doc.emit('click'), false);
  assert.equal(created, 1);
  assert.equal(resumed, 1);
  stop();
  assert.equal(doc.listeners.size, 0);
});

test('완료된 터치와 키보드 실행만 알림음을 준비하고 화살표·스페이스 스크롤은 막지 않는다', () => {
  const doc = documentEvents();
  let activations = 0;
  const stop = bindAudioActivation(doc, () => activations++);
  for (const registration of doc.listeners.values()) {
    assert.equal(registration.options.passive, true);
    assert.equal(registration.options.capture, true);
  }
  doc.emit('click', { isTrusted: false });
  doc.emit('keydown', { key: 'ArrowDown' });
  doc.emit('keydown', { key: 'PageDown' });
  doc.emit('keydown', { key: 'Enter', repeat: true });
  doc.emit('keydown', { key: ' ', ctrlKey: true });
  assert.equal(activations, 0);
  assert.equal(doc.emit('keydown', { key: ' ' }), false);
  assert.equal(doc.emit('keydown', { key: 'Enter' }), false);
  assert.equal(activations, 2);
  stop();
  doc.emit('click');
  assert.equal(activations, 2);
});

test('연속 선택은 같은 알림음 준비 요청을 중복 실행하지 않는다', async () => {
  let finish;
  let attempts = 0;
  const context = {
    state: 'suspended',
    resume() {
      attempts++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  };
  const audio = createAudioActivation(
    () => context,
    () => true,
  );
  for (let tap = 0; tap < 10; tap++) audio.unlock();
  assert.equal(attempts, 1);
  context.state = 'running';
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  audio.unlock();
  assert.equal(attempts, 1);
  assert.equal(audio.getContext(), context);
});

test('음소거는 초기화하지 않고 준비 실패 후 다음 선택에서 재시도할 수 있다', async () => {
  let enabled = false,
    created = 0,
    attempts = 0;
  const audio = createAudioActivation(
    () => {
      created++;
      return {
        state: 'suspended',
        resume() {
          attempts++;
          return attempts === 1
            ? Promise.reject(new Error('not ready'))
            : Promise.resolve();
        },
      };
    },
    () => enabled,
  );
  audio.unlock();
  assert.equal(created, 0);
  enabled = true;
  audio.unlock();
  await new Promise((resolve) => setImmediate(resolve));
  audio.unlock();
  assert.equal(created, 1);
  assert.equal(attempts, 2);
});

test('유휴 시점에 장치를 한 번 준비하고 사용자 조작에서 재생을 허용한다', () => {
  let enabled = false,
    created = 0,
    resumed = 0;
  const audio = createAudioActivation(
    () => {
      created++;
      return {
        state: 'suspended',
        resume() {
          resumed++;
        },
      };
    },
    () => enabled,
  );
  assert.equal(audio.prepare(), null);
  assert.equal(created, 0);
  enabled = true;
  assert.equal(audio.prepare(), audio.prepare());
  assert.equal(created, 1);
  assert.equal(resumed, 0);
  audio.unlock();
  assert.equal(created, 1);
  assert.equal(resumed, 1);
});

test('기기가 유휴 준비를 거부하면 사용자 조작에서 다시 시도한다', () => {
  let created = 0,
    resumed = 0;
  const audio = createAudioActivation(
    () => {
      if (++created === 1) throw new Error('activation required');
      return {
        state: 'suspended',
        resume() {
          resumed++;
        },
      };
    },
    () => true,
  );
  assert.equal(audio.prepare(), null);
  audio.unlock();
  assert.equal(created, 2);
  assert.equal(resumed, 1);
});

test('오디오 장치를 사용할 수 없는 기기에서도 입력 처리가 실패하지 않는다', () => {
  const doc = documentEvents();
  const audio = createAudioActivation(
    () => {
      throw new Error('unsupported');
    },
    () => true,
  );
  bindAudioActivation(doc, () => audio.unlock());
  assert.doesNotThrow(() => doc.emit('click'));
  assert.equal(doc.emit('pointerdown'), false);
  assert.equal(audio.getContext(), null);
});
