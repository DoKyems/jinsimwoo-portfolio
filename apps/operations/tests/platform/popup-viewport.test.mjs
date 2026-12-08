import test from 'node:test';
import assert from 'node:assert/strict';
import { popupViewportBounds } from '../../domain/platform/popup-viewport.mjs';

test('복귀 중 레이아웃 측정값이 0이어도 보이는 화면 크기를 사용한다', () => {
  assert.deepEqual(
    popupViewportBounds(0, 0, { width: 390, height: 620 }),
    { width: 390, height: 620, top: 0, left: 0 },
  );
  assert.equal(popupViewportBounds(0, 0, { width: 0, height: 0 }), null);
});

test('키보드가 열린 보이는 영역과 화면 이동을 유지한다', () => {
  assert.deepEqual(
    popupViewportBounds(390, 844, {
      width: 390,
      height: 460,
      offsetTop: 120,
      offsetLeft: 0,
    }),
    { width: 390, height: 460, top: 120, left: 0 },
  );
});
test('키보드를 닫은 뒤 남은 위치값 때문에 화면 밖으로 밀리지 않는다', () => {
  assert.deepEqual(
    popupViewportBounds(390, 844, {
      width: 390,
      height: 844,
      offsetTop: 120,
      offsetLeft: 60,
    }),
    { width: 390, height: 844, top: 0, left: 0 },
  );
});
test('회전 전 크기와 이동값이 남아도 새 화면을 벗어나지 않는다', () => {
  assert.deepEqual(
    popupViewportBounds(844, 390, {
      width: 390,
      height: 844,
      offsetTop: 120,
      offsetLeft: -10,
    }),
    { width: 390, height: 390, top: 0, left: 0 },
  );
});
test('확대 후 이동은 보이는 폭과 높이를 사용한다', () => {
  assert.deepEqual(
    popupViewportBounds(390, 844, {
      width: 195,
      height: 422,
      offsetTop: 180,
      offsetLeft: 90,
    }),
    { width: 195, height: 422, top: 180, left: 90 },
  );
});
test('지원하지 않는 브라우저와 일시적인 0/잘못된 값은 정상 화면을 사용한다', () => {
  const expected = { width: 390, height: 844, top: 0, left: 0 };
  assert.deepEqual(popupViewportBounds(390, 844), expected);
  assert.deepEqual(
    popupViewportBounds(390, 844, {
      width: 0,
      height: NaN,
      offsetTop: Infinity,
      offsetLeft: NaN,
    }),
    expected,
  );
});
