import test from 'node:test';
import assert from 'node:assert/strict';
import {
  captureDialogScrollAnchor,
  restoreDialogScrollAnchor,
} from '../../domain/platform/dialog-scroll-anchor.mjs';

function viewport() {
  let top = 660;
  let writes = 0;
  const element = {
    isConnected: true,
    get scrollTop() {
      return top;
    },
    set scrollTop(value) {
      top = value;
      writes++;
    },
    getBoundingClientRect: () => ({ top: 36, bottom: 806 }),
  };
  const field = {
    isConnected: true,
    offset: 1254,
    closest: () => element,
    getBoundingClientRect() {
      return { top: 36 + this.offset - top, bottom: 80 + this.offset - top };
    },
  };
  return {
    element,
    field,
    move(value) {
      top = value;
    },
    writes: () => writes,
  };
}

test('저장 대기 중 이동한 위치를 응답 뒤에도 유지하고 스크롤을 강제하지 않는다', () => {
  const ui = viewport();
  ui.move(0); // The user scrolls up while waiting for the server.
  const anchor = captureDialogScrollAnchor(ui.field);
  assert.equal(anchor, null);
  restoreDialogScrollAnchor(anchor);
  assert.equal(ui.element.scrollTop, 0);
  assert.equal(ui.writes(), 0);
});
test('키보드 크기가 달라져도 콘텐츠가 그대로면 스크롤을 쓰지 않는다', () => {
  const ui = viewport();
  const anchor = captureDialogScrollAnchor(ui.field);
  ui.move(320);
  restoreDialogScrollAnchor(anchor);
  assert.equal(ui.element.scrollTop, 320);
  assert.equal(ui.writes(), 0);
});
test('가입 직원 추가로 위쪽 출근시간 행이 생기면 그 높이만 보정한다', () => {
  const ui = viewport();
  const anchor = captureDialogScrollAnchor(ui.field);
  ui.move(250);
  ui.field.offset += 62;
  restoreDialogScrollAnchor(anchor);
  assert.equal(ui.element.scrollTop, 312);
  assert.equal(ui.writes(), 1);
});
test('닫힌 창이나 없는 입력란은 스크롤하지 않는다', () => {
  assert.equal(captureDialogScrollAnchor(null), null);
  const ui = viewport();
  const anchor = captureDialogScrollAnchor(ui.field);
  ui.field.offset += 62;
  ui.element.isConnected = false;
  restoreDialogScrollAnchor(anchor);
  restoreDialogScrollAnchor(null);
  assert.equal(ui.writes(), 0);
});
