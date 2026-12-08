import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contactChoices,
  parseContactFile,
  supportsNativeContactPicker,
  pickNativeContact,
} from '../../domain/platform/contact-import.mjs';

test('선택한 연락처의 여러 전화번호를 보존하고 국가번호·중복을 정리한다', () => {
  assert.deepEqual(
    contactChoices([
      {
        name: ['민주'],
        tel: ['+82 10-1234-5678', '01012345678', '02-1234-5678'],
      },
      { name: '가온', tel: 'tel:010-2345-6789;ext=123' },
      { name: '외국 손님', tel: '+44 7911 123456' },
      { name: '번호 없음', tel: ['abc', '123'] },
    ]),
    [
      { name: '민주', phone: '01012345678' },
      { name: '민주', phone: '0212345678' },
      { name: '가온', phone: '01023456789' },
      { name: '외국 손님', phone: '+447911123456' },
    ],
  );
});
test('vCard의 한국어 이름·여러 번호·줄 접기·그룹 속성을 읽는다', () => {
  const file =
    'BEGIN:VCARD\r\nVERSION:3.0\r\nN:김;민주;;;\r\nFN:김민\r\n 주\r\nitem1.TEL;TYPE=CELL:010-1234-5678\r\nTEL;TYPE=HOME:02-1234-5678\r\nEND:VCARD';
  assert.deepEqual(parseContactFile(file), [
    { name: '김민주', phone: '01012345678' },
    { name: '김민주', phone: '0212345678' },
  ]);
});
test('vCard 2.1의 UTF-8 quoted-printable 이름을 읽는다', () => {
  const encoded = Array.from(
    new TextEncoder().encode('김가온'),
    (b) => '=' + b.toString(16).padStart(2, '0'),
  ).join('');
  assert.deepEqual(
    parseContactFile(
      `BEGIN:VCARD\nFN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encoded.slice(0, 9)}=\n${encoded.slice(9)}\nTEL:0082 10 1234 5678\nEND:VCARD`,
    ),
    [{ name: '김가온', phone: '01012345678' }],
  );
});
test('잘못된 파일과 과도한 크기를 거부하고 전화번호 없는 카드는 건너뛴다', () => {
  assert.throws(() => parseContactFile('not a vCard'), /vcf/);
  assert.throws(() => parseContactFile(' '.repeat(1024 * 1024 + 1)), /1MB/);
  assert.throws(
    () => parseContactFile('BEGIN:VCARD\nEND:VCARD\n'.repeat(501)),
    /500/,
  );
  assert.deepEqual(
    parseContactFile('BEGIN:VCARD\nFN:번호 없음\nEND:VCARD'),
    [],
  );
});
const fixture = () => {
  const requests = [],
    previous = [];
  const onmessage = (e) => previous.push(e.data);
  return {
    requests,
    previous,
    onmessage,
    browser: {
      navigator: {
        userAgent: 'Android JinsimwooAndroid/1.1.0 JinsimwooContacts/1',
      },
      JinsimwooNative: {
        postMessage: (raw) => requests.push(JSON.parse(raw)),
        onmessage,
      },
    },
  };
};
test('연락처를 지원하는 새 설치 앱에서만 native picker를 사용한다', () => {
  const { browser } = fixture();
  assert.equal(supportsNativeContactPicker(browser), true);
  browser.navigator.userAgent = 'JinsimwooAndroid/1.0.0';
  assert.equal(supportsNativeContactPicker(browser), false);
  assert.equal(
    supportsNativeContactPicker({ navigator: { userAgent: 'Chrome' } }),
    false,
  );
});
test('요청 ID가 일치하는 선택 결과만 받고 기존 bridge 수신기를 복구한다', async () => {
  const f = fixture(),
    result = pickNativeContact(f.browser);
  const bridge = f.browser.JinsimwooNative,
    id = f.requests[0].id;
  assert.equal(f.requests[0].action, 'pick-contact');
  bridge.onmessage({ data: JSON.stringify({ id: 'other', ok: true }) });
  assert.equal(f.previous.length, 1);
  bridge.onmessage({
    data: JSON.stringify({
      id,
      ok: true,
      contact: { name: '민주', tel: '01012345678' },
    }),
  });
  assert.deepEqual(await result, [{ name: '민주', tel: '01012345678' }]);
  assert.equal(bridge.onmessage, f.onmessage);
});
test('사용자 취소는 빈 결과이고 화면 종료는 요청을 정리한다', async () => {
  const f = fixture(),
    result = pickNativeContact(f.browser);
  f.browser.JinsimwooNative.onmessage({
    data: JSON.stringify({ id: f.requests[0].id, cancelled: true }),
  });
  assert.deepEqual(await result, []);
  const controller = new AbortController();
  const aborted = pickNativeContact(f.browser, controller.signal);
  controller.abort();
  await assert.rejects(aborted, { name: 'AbortError' });
  assert.equal(f.browser.JinsimwooNative.onmessage, f.onmessage);
});
test('native picker 오류를 전달하고 중단된 요청은 전송하지 않는다', async () => {
  const f = fixture(),
    result = pickNativeContact(f.browser);
  f.browser.JinsimwooNative.onmessage({
    data: JSON.stringify({
      id: f.requests[0].id,
      ok: false,
      error: '선택 불가',
    }),
  });
  await assert.rejects(result, /선택 불가/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(pickNativeContact(f.browser, controller.signal), {
    name: 'AbortError',
  });
  assert.equal(f.requests.length, 1);
});
