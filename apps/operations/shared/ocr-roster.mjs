// OCR cleanup is separate from manual entry: uncertain readings need explicit review.
const headings = new Set(
  '이름 성명 직원 출근자 명단 출근 퇴근 휴무 휴가 연차 스케줄 스케쥴 근무표 근무 일정 날짜 요일 시간 비고 구분 오전 오후 마감 오픈 점심 저녁 홀 주방 알바 아르바이트 정직원 사장 사장님 관리자 월요일 화요일 수요일 목요일 금요일 토요일 일요일 월 화 수 목 금 토 일 합계 총원 인원 매장 진심우 대기 담당 테이블 팀장 실장 님 근무자 근무시간 휴게시간 교대 교체'.split(
    ' ',
  ),
);
const normalize = (value) =>
  String(value || '')
    .normalize('NFKC')
    .trim();

export function ocrTokens(text) {
  return normalize(text)
    .replace(/(?:출근자?|직원|근무자?)\s*명단/g, ' ')
    .replace(/\d{4}\s*[-/.년]\s*\d{1,2}\s*[-/.월]\s*\d{1,2}일?/g, ' ')
    .replace(
      /\d{1,2}\s*[:：]\s*\d{2}(?:\s*[~～–—-]\s*\d{1,2}\s*[:：]\s*\d{2})?/g,
      ' ',
    )
    .replace(/\d{1,2}\s*(?:월|일|시|분)|\d+\s*명/g, ' ')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .split(/[\s,;、|/\\·•:~～–—]+/u)
    .map((value) => value.replace(/^[\d.)\-]+|[.!?\-]+$/g, '').trim())
    .filter(
      (value) =>
        value &&
        !headings.has(value) &&
        !/^(?:off|am|pm|name|total|mon|tue|wed|thu|fri|sat|sun)$/i.test(
          value,
        ) &&
        !/^[\d\p{P}\p{S}]+$/u.test(value),
    );
}

function distance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(
        row[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    previous = row;
  }
  return previous[b.length];
}

function suggestionsFor(raw, known) {
  const aliases = known.filter(
    (name) =>
      /^[가-힣]{3,4}$/.test(raw) &&
      raw.length === name.length + 1 &&
      raw.endsWith(name),
  );
  if (aliases.length) return aliases.slice(0, 3);
  const compact = raw.replace(/\s/g, '');
  if (compact !== raw && known.includes(compact)) return [compact];
  const scores = known
    .filter((name) => Math.abs(name.length - raw.length) <= 1)
    .map((name) => ({
      name,
      distance: distance(raw.normalize('NFD'), name.normalize('NFD')),
    }))
    .filter((item) => item.distance <= 2);
  scores.sort(
    (a, b) => a.distance - b.distance || a.name.localeCompare(b.name, 'ko'),
  );
  return scores.slice(0, 3).map((item) => item.name);
}

function readings(pass) {
  const words = (pass.blocks || []).flatMap((block) =>
    (block.paragraphs || []).flatMap((paragraph) =>
      (paragraph.lines || []).flatMap((line) => line.words || []),
    ),
  );
  return words.length
    ? [
        ...words.map((word) => ({
          text: word.text,
          confidence: Number(word.confidence) || 0,
        })),
        { text: pass.text, confidence: Number(pass.confidence) || 0 },
      ]
    : [{ text: pass.text, confidence: Number(pass.confidence) || 0 }];
}

export function reconcileOcr(passes, knownNames = []) {
  const known = [...new Set(knownNames.map(normalize).filter(Boolean))];
  const found = new Map();
  passes.forEach((pass, index) => {
    for (const reading of readings(pass))
      for (const raw of ocrTokens(reading.text)) {
        const value = found.get(raw) || {
          raw,
          confidence: 0,
          passes: new Set(),
        };
        value.confidence = Math.max(value.confidence, reading.confidence);
        value.passes.add(index);
        found.set(raw, value);
      }
  });
  const names = [],
    review = [];
  for (const value of found.values()) {
    const { raw, confidence } = value;
    if (known.includes(raw)) {
      names.push(raw);
      continue;
    }
    const suggestions = suggestionsFor(raw, known);
    const plausible =
      /^[가-힣]{2,4}(?:[A-Za-z]|\d)?$/.test(raw) ||
      /^[A-Za-z][A-Za-z'-]{1,19}$/.test(raw);
    if (
      !known.length &&
      !suggestions.length &&
      plausible &&
      (confidence >= 80 || (value.passes.size > 1 && confidence >= 55))
    )
      names.push(raw);
    else if (
      plausible ||
      suggestions.length ||
      /^[가-힣ㄱ-ㅎㅏ-ㅣ]{2,8}$/.test(raw)
    )
      review.push({
        raw,
        suggestions,
        reason: suggestions.length ? '가입 이름 확인' : '인식 결과 확인',
      });
  }
  return {
    names: [...new Set(names)].slice(0, 100),
    review: review.slice(0, 100),
    rawText: passes
      .map((pass, i) => `${i + 1}차 인식\n${String(pass.text || '').trim()}`)
      .join('\n\n'),
  };
}

export function cropBounds(region, width, height) {
  const clamp = (value) => Math.max(0, Math.min(1, Number(value) || 0));
  const x0 = clamp(region?.x0 ?? 0),
    y0 = clamp(region?.y0 ?? 0);
  const x1 = clamp(region?.x1 ?? 1),
    y1 = clamp(region?.y1 ?? 1);
  const left = Math.min(width - 1, Math.floor(Math.min(x0, x1) * width)),
    top = Math.min(height - 1, Math.floor(Math.min(y0, y1) * height));
  return {
    left,
    top,
    width: Math.max(1, Math.ceil(Math.max(x0, x1) * width) - left),
    height: Math.max(1, Math.ceil(Math.max(y0, y1) * height) - top),
  };
}

export function enhancePixels(data) {
  const histogram = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    const gray = Math.round(
      0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2],
    );
    histogram[gray]++;
  }
  const count = data.length / 4;
  let low = 0,
    high = 255,
    total = 0;
  while (low < 254 && total + histogram[low] < count * 0.015)
    total += histogram[low++];
  total = 0;
  while (high > low + 1 && total + histogram[high] < count * 0.015)
    total += histogram[high--];
  const dark = histogram.slice(0, 110).reduce((a, b) => a + b, 0) > count * 0.6;
  for (let i = 0; i < data.length; i += 4) {
    let gray =
      ((0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] - low) *
        255) /
      Math.max(40, high - low);
    gray = Math.max(0, Math.min(255, gray));
    if (dark) gray = 255 - gray;
    data[i] = data[i + 1] = data[i + 2] = Math.round(gray);
    data[i + 3] = 255;
  }
  return data;
}

// Remove long table rules on the second pass; short character strokes remain.
export function removeTableLines(data, width, height) {
  const mask = new Uint8Array(width * height);
  const dark = (x, y) => data[(y * width + x) * 4] < 180;
  const minimumX = Math.max(60, Math.round(width * 0.18));
  const minimumY = Math.max(60, Math.round(height * 0.18));
  for (let y = 0; y < height; y++) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      if (x < width && dark(x, y)) {
        if (start < 0) start = x;
      } else if (start >= 0) {
        if (x - start >= minimumX)
          for (let at = start; at < x; at++) mask[y * width + at] = 1;
        start = -1;
      }
    }
  }
  for (let x = 0; x < width; x++) {
    let start = -1;
    for (let y = 0; y <= height; y++) {
      if (y < height && dark(x, y)) {
        if (start < 0) start = y;
      } else if (start >= 0) {
        if (y - start >= minimumY)
          for (let at = start; at < y; at++) mask[at * width + x] = 1;
        start = -1;
      }
    }
  }
  for (let i = 0; i < mask.length; i++)
    if (mask[i]) data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255;
  return data;
}
