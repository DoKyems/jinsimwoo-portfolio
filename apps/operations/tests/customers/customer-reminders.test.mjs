import test from 'node:test';
import assert from 'node:assert/strict';
import { saveReservation, removeReservation } from '../../domain/reservations/reservations.mjs';
import {
  defaultMessageTemplate,
  configureRequestedReminders,
  saveMessageConfig,
  reminderPlan,
  claimCustomerReminder,
  completeCustomerReminder,
  retryCustomerReminder,
  mobileNumber,
  customerMessageSnapshot,
} from '../../domain/customers/customer-reminders.mjs';
import { sendCustomerSms } from '../../integrations/sms/sms-provider.mjs';
const manager = { id: 'manager', name: '관리', role: 'manager' };
const owner = { id: 'owner', name: '손CEO', role: 'owner' };
const at = (day, time = '10:00') =>
  Date.parse(`2026-10-${day}T${time}:00+09:00`);
const booking = {
  id: 'reservation-100',
  revision: 0,
  date: '2026-10-20',
  time: '18:30',
  tableId: 1,
  guests: 4,
  name: '테스트',
  phone: '01012345678',
  memo: '',
  smsEnabled: true,
};
const settings = {
  revision: 0,
  enabled: true,
  times: { 7: '10:00', 1: '11:00', 0: '12:00' },
  template: defaultMessageTemplate,
};
function fixture() {
  const s = { reservations: [] };
  saveMessageConfig(s, manager, settings, true, at('01'));
  saveReservation(s, manager, booking, at('01'));
  // Existing bookings do not acquire a registration event during migration.
  delete s.reservations[0].registrationSmsAt;
  return s;
}

function registrationFixture() {
  const s = { reservations: [] };
  saveMessageConfig(s, manager, settings, true, at('01'));
  saveReservation(s, owner, booking, at('02'));
  return s;
}
test('새 문구를 한 번 적용하고 발송 시각·이력·후속 문구 변경은 보존한다', () => {
  const s = fixture();
  const job = claimCustomerReminder(s, at('13'));
  completeCustomerReminder(s, job, { status: 'accepted' }, at('13') + 100);
  s.migrations = {
    reservationSmsFourStages20260928: true,
    reservationSmsFriendlyCopy20260928: true,
    reservationSmsDetailsCopy20260929: true,
    reservationSmsFinalLinkCopy20260929: true,
  };
  s.customerMessages.config.template = '이전 문구';
  const times = structuredClone(s.customerMessages.config.times);
  assert.equal(configureRequestedReminders(s, true, at('13') + 200), true);
  assert.equal(s.customerMessages.config.template, defaultMessageTemplate);
  assert.equal(s.migrations.reservationSmsCustomerPhone20260929, true);
  assert.deepEqual(s.customerMessages.config.times, times);
  assert.equal(claimCustomerReminder(s, at('13') + 300), null);
  const next = reminderPlan(s, at('13')).find((p) => p.days === 1);
  assert.match(next.text, /\[날짜\] 2026\.10\.20 \(화\)/);
  assert.match(
    next.text,
    /감사합니다\.\n\nhttp:\/\/localhost:3000\/reservation\/[a-f0-9]{48}$/,
  );
  s.customerMessages.config.template = '관리자가 수정한 문구';
  assert.equal(configureRequestedReminders(s, true, at('13') + 400), false);
  assert.equal(s.customerMessages.config.template, '관리자가 수정한 문구');
});
test('신규 예약은 등록 직후와 7일 전·전날·당일 총 네 단계를 예약한다', () => {
  const s = registrationFixture();
  const messages = reminderPlan(s, at('02')).map((p) => p.text);
  assert.equal(messages.length, 4);
  for (const message of messages) {
    assert.ok(
      message.startsWith(
        '예약해 주셔서 감사드립니다.\n진심우에서 예약 내용을 안내드립니다',
      ),
    );
    assert.ok(
      message.includes(
        '[날짜] 2026.10.20 (화)\n[시간] 18:30\n[인원] 4명\n[전화번호] 010-1234-5678',
      ),
    );
    assert.ok(
      message.endsWith('/reservation/' + s.reservations[0].detailsToken),
    );
    assert.ok(!message.includes('테이블'));
    assert.ok(!message.includes('자세히 보기'));
    assert.ok(message.includes('아래 링크를 눌러 주세요.'));
    assert.equal(message.match(/https?:\/\//g)?.length, 1);
  }
  assert.deepEqual(
    reminderPlan(s, at('02')).map((p) => [p.days, p.dueAt]),
    [
      ['created', at('02')],
      [7, at('13')],
      [1, at('19', '11:00')],
      [0, at('20', '12:00')],
    ],
  );
  assert.equal(claimCustomerReminder(s, at('02'), booking.id).days, 'created');
  assert.equal(claimCustomerReminder(s, at('02'), booking.id), null);
});
test('예약 등록 권한이 있는 모든 직급이 등록하면 즉시 발송 대상으로 만든다', () => {
  for (const role of ['owner', 'developer', 'manager', 'male_staff']) {
    const s = { reservations: [] };
    saveMessageConfig(s, manager, settings, true, at('01'));
    saveReservation(s, { id: role, name: role, role }, booking, at('02'));
    assert.equal(
      claimCustomerReminder(s, at('02'), booking.id)?.days,
      'created',
    );
  }
});

test('정기 안내 시각에 등록한 예약은 본문과 링크가 담긴 등록 문자 한 건만 보낸다', () => {
  for (const [day, time] of [
    ['13', '12:00'],
    ['19', '14:00'],
    ['20', '15:00'],
  ]) {
    const s = { reservations: [] };
    const now = at(day, time);
    configureRequestedReminders(s, true, at('01'));
    saveReservation(s, owner, booking, now);
    const due = reminderPlan(s, now).filter((p) => p.dueAt <= now);
    assert.deepEqual(
      due.map((p) => p.days),
      ['created'],
    );
    const claim = claimCustomerReminder(s, now, booking.id);
    assert.ok(claim.text.includes('[전화번호] 010-1234-5678'));
    assert.equal(claim.text.match(/https?:\/\//g)?.length, 1);
    completeCustomerReminder(s, claim, { status: 'accepted' }, now + 100);
    assert.equal(claimCustomerReminder(s, now + 200), null);
  }
});

test('예약 전화번호를 수정하면 아직 보내지 않은 문자 내용과 수신번호를 함께 갱신한다', () => {
  const s = registrationFixture();
  const first = claimCustomerReminder(s, at('02'));
  completeCustomerReminder(s, first, { status: 'accepted' }, at('02') + 100);
  saveReservation(
    s,
    owner,
    { ...s.reservations[0], phone: '01087654321' },
    at('03'),
  );
  const next = claimCustomerReminder(s, at('13'));
  assert.equal(next.phone, '01087654321');
  assert.ok(next.text.includes('[전화번호] 010-8765-4321'));
  assert.ok(!next.text.includes('010-1234-5678'));
  assert.ok(!next.text.includes('010-0000-0000'));
});
test('같은 날짜의 테이블을 반복 변경해도 각 안내는 한 번씩만 보낸다', () => {
  const s = registrationFixture();
  for (const [days, due] of [
    ['created', at('02')],
    [7, at('13')],
    [1, at('19', '11:00')],
    [0, at('20', '12:00')],
  ]) {
    const job = claimCustomerReminder(s, due);
    assert.equal(job.days, days);
    completeCustomerReminder(s, job, { status: 'accepted' }, due + 100);
    for (const [index, tableId] of [2, 3, 4, 7, 8, 9, 1].entries()) {
      const now = due + 1000 + index * 100;
      saveReservation(
        s,
        manager,
        { ...s.reservations[0], tableId, tableIds: [tableId] },
        now,
      );
      assert.equal(claimCustomerReminder(s, now), null);
    }
  }
  assert.equal(s.customerMessages.jobs.length, 4);
});
test('등록 요청 재전송과 날짜·전화번호 수정으로 등록 문자를 중복 발송하지 않는다', () => {
  const s = registrationFixture();
  saveReservation(s, owner, booking, at('02') + 100);
  const job = claimCustomerReminder(s, at('02') + 200, booking.id);
  completeCustomerReminder(s, job, { status: 'accepted' }, at('02') + 300);
  saveReservation(
    s,
    owner,
    { ...s.reservations[0], date: '2026-10-21', phone: '01087654321' },
    at('02') + 400,
  );
  assert.equal(
    claimCustomerReminder(s, at('02') + 500, booking.id).days,
    'updated',
  );
  assert.equal(claimCustomerReminder(s, at('02') + 600, booking.id), null);
  assert.equal(
    reminderPlan(s, at('02')).find((p) => p.days === 'created').status,
    'accepted',
  );
});
test('기존 예약 수정·문자 해제·예약 취소는 등록 문자를 만들지 않는다', () => {
  const s = registrationFixture();
  delete s.reservations[0].registrationSmsAt;
  saveReservation(
    s,
    owner,
    { ...s.reservations[0], guests: 5 },
    at('02') + 100,
  );
  assert.equal(
    claimCustomerReminder(s, at('02') + 200, booking.id).days,
    'updated',
  );
  assert.ok(!reminderPlan(s, at('02')).some((p) => p.days === 'created'));
  const t = registrationFixture();
  saveReservation(
    t,
    owner,
    { ...t.reservations[0], smsEnabled: false },
    at('02') + 100,
  );
  assert.equal(claimCustomerReminder(t, at('02') + 200, booking.id), null);
  removeReservation(t, owner, { id: booking.id, revision: 2 });
  assert.equal(reminderPlan(t, at('02')).length, 0);
});
test('자동 발송이 꺼진 상태의 등록은 켠 뒤에도 등록 문자를 소급 발송하지 않는다', () => {
  const s = { reservations: [] };
  saveMessageConfig(
    s,
    manager,
    { ...settings, enabled: false },
    true,
    at('01'),
  );
  saveReservation(s, owner, booking, at('02'));
  saveMessageConfig(
    s,
    manager,
    { ...settings, revision: 1 },
    true,
    at('02') + 100,
  );
  assert.equal(claimCustomerReminder(s, at('02') + 200, booking.id), null);
});
test('늦게 받은 예약은 등록 문자와 남은 알림만 보내고 다른 예약보다 먼저 처리한다', () => {
  const s = registrationFixture();
  saveReservation(
    s,
    owner,
    { ...booking, id: 'reservation-200' },
    at('19', '12:00'),
  );
  assert.deepEqual(
    reminderPlan(s, at('19', '12:00'))
      .filter((p) => p.reservationId === 'reservation-200')
      .map((p) => p.days),
    ['created', 0],
  );
  assert.equal(
    claimCustomerReminder(s, at('19', '12:00'), 'reservation-200')
      .reservationId,
    'reservation-200',
  );
});
test('등록 문자의 불확실한 결과는 자동 재발송하지 않고 명확한 실패만 재시도한다', () => {
  const s = registrationFixture();
  const job = claimCustomerReminder(s, at('02'), booking.id);
  assert.equal(claimCustomerReminder(s, at('02') + 120001, booking.id), null);
  assert.equal(s.customerMessages.jobs[0].status, 'unknown');
  const t = registrationFixture();
  const failed = claimCustomerReminder(t, at('02'), booking.id);
  completeCustomerReminder(t, failed, { status: 'failed' }, at('02') + 100);
  retryCustomerReminder(
    t,
    owner,
    { id: failed.id, attemptId: failed.attemptId },
    at('02') + 200,
  );
  assert.ok(claimCustomerReminder(t, at('02') + 300, booking.id));
});

test('7일·전날·당일 발송 시각을 한국시간으로 계산한다', () => {
  const s = fixture();
  assert.deepEqual(
    reminderPlan(s, at('01')).map((p) => p.dueAt),
    [at('13'), at('19', '11:00'), at('20', '12:00')],
  );
  assert.equal(claimCustomerReminder(s, at('13') - 1), null);
  assert.match(
    claimCustomerReminder(s, at('13')).text,
    /\[시간\] 18:30\n\[인원\] 4명/,
  );
});
test('중복 실행은 동일 예약·시점의 문자를 다시 보내지 않는다', () => {
  const s = fixture(),
    a = claimCustomerReminder(s, at('13'));
  assert.ok(a);
  assert.equal(claimCustomerReminder(s, at('13')), null);
  completeCustomerReminder(s, a, { status: 'accepted' }, at('13') + 1000);
  assert.equal(claimCustomerReminder(s, at('13') + 2000), null);
  assert.equal(claimCustomerReminder(s, at('19', '11:00')).days, 1);
});
test('응답 불명·중단된 요청은 자동 재발송하지 않는다', () => {
  const s = fixture(),
    a = claimCustomerReminder(s, at('13'));
  assert.equal(claimCustomerReminder(s, at('13') + 120001), null);
  assert.equal(s.customerMessages.jobs[0].status, 'unknown');
  assert.throws(() =>
    retryCustomerReminder(
      s,
      manager,
      { id: a.id, attemptId: a.attemptId },
      at('13') + 130000,
    ),
  );
  completeCustomerReminder(s, a, { status: 'accepted' }, at('13') + 135000);
  assert.equal(s.customerMessages.jobs[0].status, 'accepted');
});
test('늦게 등록된 예약은 지난 알림을 몰아 보내지 않는다', () => {
  const s = fixture();
  s.reservations = [];
  saveReservation(s, manager, booking, at('19', '12:00'));
  assert.deepEqual(
    reminderPlan(s, at('19', '12:00')).map((p) => p.days),
    ['created', 0],
  );
  assert.equal(claimCustomerReminder(s, at('19', '12:00')).days, 'created');
  assert.equal(claimCustomerReminder(s, at('19', '12:00')), null);
});
test('예약 변경·취소 및 개별 발송 해제를 반영한다', () => {
  const s = fixture();
  saveReservation(
    s,
    manager,
    { ...booking, revision: 1, time: '19:30', guests: 3 },
    at('02'),
  );
  assert.match(
    reminderPlan(s, at('13'))[0].text,
    /\[시간\] 19:30\n\[인원\] 3명/,
  );
  saveReservation(
    s,
    manager,
    { ...s.reservations[0], smsEnabled: false },
    at('03'),
  );
  assert.equal(claimCustomerReminder(s, at('13')), null);
  removeReservation(s, manager, { id: booking.id, revision: 3 });
  assert.equal(reminderPlan(s, at('13')).length, 0);
});
test('발송 중 예약 변경은 차단하고 접수 후 메모 변경은 중복 발송하지 않는다', () => {
  const s = fixture(),
    job = claimCustomerReminder(s, at('13'));
  assert.throws(
    () =>
      saveReservation(
        s,
        manager,
        { ...s.reservations[0], guests: 5 },
        at('13') + 1000,
      ),
    /발송 중/,
  );
  completeCustomerReminder(s, job, { status: 'accepted' }, at('13') + 2000);
  saveReservation(
    s,
    manager,
    { ...s.reservations[0], memo: '추가' },
    at('13') + 3000,
  );
  assert.equal(claimCustomerReminder(s, at('13') + 4000), null);
});
test('자동 발송·개별 예약 동의·정상 휴대폰 번호·연결을 확인한다', () => {
  const s = fixture();
  assert.throws(() =>
    saveMessageConfig(
      s,
      manager,
      { ...settings, revision: 1 },
      false,
      at('02'),
    ),
  );
  assert.throws(() =>
    saveMessageConfig(
      s,
      { role: 'employee' },
      { ...settings, revision: 1 },
      true,
      at('02'),
    ),
  );
  assert.throws(() => saveMessageConfig(s, manager, settings, true, at('02')));
  saveMessageConfig(
    s,
    manager,
    { ...settings, revision: 1, enabled: false },
    true,
    at('02'),
  );
  assert.equal(claimCustomerReminder(s, at('13')), null);
  assert.equal(mobileNumber('+82 10-1234-5678'), '01012345678');
  assert.equal(mobileNumber('0212345678'), null);
  assert.throws(() =>
    saveReservation(s, manager, { ...s.reservations[0], phone: '' }, at('02')),
  );
});
test('재활성화·1시간 넘는 장애·예약 마감 뒤에는 밀린 알림을 발송하지 않는다', () => {
  const s = fixture();
  assert.equal(claimCustomerReminder(s, at('13', '11:01')), null);
  assert.equal(claimCustomerReminder(s, at('20', '19:00')), null);
  saveMessageConfig(
    s,
    manager,
    { ...settings, revision: 1, enabled: false },
    true,
    at('12'),
  );
  saveMessageConfig(s, manager, { ...settings, revision: 2 }, true, at('14'));
  assert.equal(claimCustomerReminder(s, at('14')), null);
  assert.deepEqual(
    reminderPlan(s, at('14')).map((p) => p.days),
    [1, 0],
  );
});
test('확실히 거절된 요청만 최신 내용으로 수동 재시도하고 취소 예약은 제외한다', () => {
  const s = fixture(),
    a = claimCustomerReminder(s, at('13'));
  completeCustomerReminder(s, a, { status: 'failed' }, at('13') + 1000);
  retryCustomerReminder(
    s,
    manager,
    { id: a.id, attemptId: a.attemptId },
    at('13') + 2000,
  );
  const b = claimCustomerReminder(s, at('13') + 3000);
  assert.notEqual(a.attemptId, b.attemptId);
  completeCustomerReminder(s, a, { status: 'accepted' });
  assert.equal(s.customerMessages.jobs[0].status, 'sending');
  completeCustomerReminder(s, b, { status: 'failed' }, at('13') + 4000);
  removeReservation(s, manager, { id: booking.id, revision: 1 });
  assert.throws(() =>
    retryCustomerReminder(
      s,
      manager,
      { id: b.id, attemptId: b.attemptId },
      at('13') + 5000,
    ),
  );
});
test('발송 설정과 이력에는 비밀키가 없고 번호는 마스킹한다', () => {
  const s = fixture();
  claimCustomerReminder(s, at('13'));
  const view = customerMessageSnapshot(s, true, at('13'));
  assert.equal(view.history[0].phone, '010-****-5678');
  assert.ok(!JSON.stringify(view).includes('01012345678'));
});
const env = {
  DELIVERY_ENABLED: 'true',
  SOLAPI_API_KEY: 'test-key',
  SOLAPI_API_SECRET: 'test-secret',
  SMS_SENDER: '0212345678',
};
test('문자 API는 서버 서명·고정 주소·수동 리다이렉트·정확한 내용으로 요청하고 접수만 표시한다', async () => {
  const job = claimCustomerReminder(fixture(), at('13'));
  let requests = 0;
  const result = await sendCustomerSms(
    env,
    { ...job, subject: '진심우 예약 안내' },
    async (url, options) => {
      requests++;
      assert.equal(url, 'https://api.solapi.com/messages/v4/send-many/detail');
      assert.equal(options.redirect, 'manual');
      assert.match(
        options.headers.Authorization,
        /^HMAC-SHA256 apiKey=test-key, date=.+, salt=.+, signature=[0-9a-f]{64}$/,
      );
      const body = JSON.parse(options.body);
      assert.equal(body.messages.length, 1);
      assert.equal(body.messages[0].subject, '진심우 예약 안내');
      assert.equal(body.messages[0].to, job.phone);
      assert.equal(body.messages[0].text, job.text);
      assert.equal(body.messages[0].type, 'LMS');
      assert.equal(body.messages[0].autoTypeDetect, false);
      assert.ok(body.messages[0].text.includes('[전화번호] 010-1234-5678'));
      assert.equal(body.messages[0].text.match(/https?:\/\//g)?.length, 1);
      assert.match(
        body.messages[0].text,
        /감사합니다\.\n\nhttps?:\/\/.+\/reservation\/[a-f0-9]{48}$/,
      );
      assert.ok(!options.body.includes('test-secret'));
      return Response.json({
        failedMessageList: [],
        groupInfo: { groupId: 'test-group', count: { registeredSuccess: 1 } },
        messageList: [{ messageId: 'test-message' }],
      });
    },
  );
  assert.equal(result.status, 'accepted');
  assert.equal(requests, 1);
});
test('문자 API 타임아웃·서버오류·알 수 없는 응답은 성공으로 처리하거나 재시도하지 않는다', async () => {
  for (const fetcher of [
    async () => {
      throw Error('timeout');
    },
    async () => new Response('error', { status: 500 }),
    async () => Response.json({}),
  ])
    assert.equal(
      (
        await sendCustomerSms(
          env,
          { id: 'x', phone: '01012345678', text: '테스트' },
          fetcher,
        )
      ).status,
      'unknown',
    );
  const failed = await sendCustomerSms(
    env,
    { id: 'x', phone: '01012345678', text: '테스트' },
    async () => Response.json({ failedMessageList: [{ statusCode: '4000' }] }),
  );
  assert.equal(failed.status, 'failed');
  await assert.rejects(() => sendCustomerSms({}, {}));
});
