import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ocrTokens,
  reconcileOcr,
  cropBounds,
  enhancePixels,
  removeTableLines,
} from '../../domain/platform/ocr-roster.mjs';
const pass = (text, confidence = 90) => ({ text, confidence });

test('표의 날짜·요일·시간·인원·머리글은 제거하고 공백마다 이름을 분리한다', () => {
  assert.deepEqual(
    ocrTokens(
      '2026.09.09 출근 명단\n수요일 성명 근무시간 비고\n민주 17:00~23:00\n서연 18시 지훈 2명 OFF\n김민수A / 김민수B',
    ),
    ['민주', '서연', '지훈', '김민수A', '김민수B'],
  );
});
test('서로 다른 인식 결과에서 확인된 가입 이름을 합치고 중복 제거한다', () => {
  const result = reconcileOcr(
    [pass('민주 서연'), pass('서연 지훈')],
    ['민주', '서연', '지훈', '오늘안나온직원'],
  );
  assert.deepEqual(result.names, ['민주', '서연', '지훈']);
  assert.ok(!result.names.includes('오늘안나온직원'));
  assert.equal(result.review.length, 0);
});
test('오인식·성이 붙은 이름은 후보만 제안하며 다른 직원으로 자동 변경하지 않는다', () => {
  const result = reconcileOcr([pass('김민주 민쥬')], ['민주', '민수']);
  assert.deepEqual(result.names, []);
  assert.ok(result.review.every((item) => item.suggestions.includes('민주')));
});
test('등록된 직원이 있어도 신규 이름을 버리지 않고 확인 항목에 보관한다', () => {
  const result = reconcileOcr([pass('서연')], ['민주']);
  assert.deepEqual(result.names, []);
  assert.equal(result.review[0].raw, '서연');
});
test('직원 사전이 없으면 확실한 이름을 추출하고 낮은 신뢰도는 검토 대상으로 남긴다', () => {
  assert.deepEqual(reconcileOcr([pass('민주 서연')]).names, ['민주', '서연']);
  const unclear = reconcileOcr([pass('민주', 24)]);
  assert.deepEqual(unclear.names, []);
  assert.equal(unclear.review[0].raw, '민주');
});
test('단어별 신뢰도를 사용해 한 장의 평균 신뢰도가 낮아도 선명한 이름을 살린다', () => {
  const data = {
    text: '민주\n서연',
    confidence: 40,
    blocks: [
      {
        paragraphs: [
          {
            lines: [
              {
                words: [
                  { text: '민주', confidence: 93 },
                  { text: '서연', confidence: 20 },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  const result = reconcileOcr([data]);
  assert.deepEqual(result.names, ['민주']);
  assert.equal(result.review[0].raw, '서연');
});
test('빈 사진·숫자만 있는 사진은 직원 이름을 만들지 않는다', () => {
  assert.deepEqual(
    reconcileOcr([pass(''), pass('12:30 3명 2026/9/9')], ['민주']).names,
    [],
  );
});
test('잘라 읽기 범위를 사진 안으로 제한하고 역방향 드래그도 같은 범위로 계산한다', () => {
  assert.deepEqual(
    cropBounds({ x0: 0.8, y0: 0.9, x1: 0.2, y1: 0.1 }, 100, 100),
    { left: 20, top: 10, width: 60, height: 80 },
  );
  assert.deepEqual(cropBounds({ x0: -1, y0: -1, x1: 2, y1: 2 }, 100, 200), {
    left: 0,
    top: 0,
    width: 100,
    height: 200,
  });
  assert.deepEqual(cropBounds({ x0: 1, y0: 1, x1: 1, y1: 1 }, 100, 200), {
    left: 99,
    top: 199,
    width: 1,
    height: 1,
  });
});
test('어두운 화면의 흰 글자는 밝은 배경의 검은 글자로 바꾸고 입력 크기를 유지한다', () => {
  const pixels = new Uint8ClampedArray([
    10, 10, 10, 255, 10, 10, 10, 255, 10, 10, 10, 255, 240, 240, 240, 255,
  ]);
  const output = enhancePixels(pixels);
  assert.equal(output.length, 16);
  assert.ok(output[0] > 230);
  assert.ok(output[12] < 25);
  assert.equal(output[15], 255);
});

test('두 번째 인식은 긴 표 선을 제거하고 짧은 글자 획은 유지한다', () => {
  const pixels = new Uint8ClampedArray(100 * 100 * 4).fill(255);
  const mark = (x, y) => {
    const i = (y * 100 + x) * 4;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = 0;
  };
  for (let x = 0; x < 100; x++) mark(x, 5);
  for (let y = 0; y < 100; y++) mark(5, y);
  for (let x = 30; x < 40; x++) mark(x, 30);
  removeTableLines(pixels, 100, 100);
  assert.equal(pixels[(5 * 100 + 30) * 4], 255);
  assert.equal(pixels[(30 * 100 + 5) * 4], 255);
  assert.equal(pixels[(30 * 100 + 35) * 4], 0);
});
