import test from 'node:test';
import assert from 'node:assert/strict';
import {
  saveReservation,
  removeReservation,
  reservationSnapshot,
} from '../../domain/reservations/reservations.mjs';
import { reservationTables } from '../../domain/reservations/reservation-tables.mjs';
import {
  defaultMessageConfig,
  claimCustomerReminder,
  completeCustomerReminder,
  queueManualReservationMessage,
  reminderPlan,
  customerMessageSnapshot,
  retryCustomerReminder,
  isCustomerMessageDue,
} from '../../domain/customers/customer-reminders.mjs';
import { sendCustomerSms } from '../../integrations/sms/sms-provider.mjs';
const at = Date.parse('2026-10-01T18:00:00+09:00');
const manager = { id: 'manager', role: 'manager', name: '관리자' };
const input = {
  id: 'reservation-multiple',
  revision: 0,
  date: '2026-10-20',
  time: '18:30',
  tableId: 1,
  name: '손님',
  guests: 8,
  phone: '01012345678',
  memo: '',
  smsEnabled: true,
};
function fixture() {
  const s = {
    customerMessages: {
      config: { ...defaultMessageConfig(), enabled: true },
      jobs: [],
    },
  };
  saveReservation(s, manager, input, at);
  const initial = claimCustomerReminder(s, at, input.id);
  completeCustomerReminder(s, initial, { status: 'accepted' }, at + 1);
  return s;
}
const current = (s) => structuredClone(s.reservations[0]);
const manual = (s, requestId = crypto.randomUUID()) => ({
  id: input.id,
  revision: s.reservations[0].revision,
  requestId,
});

test('고객 정보 다섯 항목은 수정마다 한 건, 테이블·메모·동일 내용은 추가 발송하지 않는다', () => {
  for (const change of [
    { date: '2026-10-21' },
    { time: '19:00' },
    { guests: 10 },
    { name: '변경손님' },
    { phone: '01087654321' },
  ]) {
    const s = fixture();
    saveReservation(s, manager, { ...current(s), ...change }, at + 1000);
    const job = claimCustomerReminder(s, at + 1001, input.id);
    assert.equal(job.days, 'updated');
    assert.equal(job.phone, change.phone || input.phone);
    assert.match(job.text, /^\[진심우 예약 변경\]/);
    assert.equal(job.text.match(/https?:\/\//g).length, 1);
    completeCustomerReminder(s, job, { status: 'accepted' }, at + 1002);
    saveReservation(s, manager, current(s), at + 1003);
    saveReservation(
      s,
      manager,
      { ...current(s), tableIds: [1, 2, 3], memo: '내부 변경' },
      at + 1004,
    );
    assert.equal(claimCustomerReminder(s, at + 1005, input.id), null);
    assert.equal(s.customerMessages.jobs.length, 2);
  }
});

test('저장 재시도·충돌이 추가 문자를 만들지 않으며 최신 변경 이전의 대기 문자는 취소한다', () => {
  const s = fixture(),
    first = { ...current(s), phone: '01087654321' };
  saveReservation(s, manager, first, at + 1000);
  assert.throws(
    () => saveReservation(s, manager, first, at + 1001),
    /다른 기기/,
  );
  saveReservation(
    s,
    manager,
    { ...current(s), phone: '01098765432' },
    at + 1002,
  );
  const job = claimCustomerReminder(s, at + 1003, input.id);
  assert.equal(job.phone, '01098765432');
  assert.equal(
    s.customerMessages.jobs.find((j) => j.id.endsWith('updated:2')).status,
    'cancelled',
  );
  assert.equal(claimCustomerReminder(s, at + 1004, input.id), null);
  const view = customerMessageSnapshot(s, true, at + 1004);
  assert.ok(!JSON.stringify(view).includes('01098765432'));
  assert.ok(!JSON.stringify(view).includes('fingerprint'));
});

test('예약 수정 문자는 자동 발송 해제·개별 해제·마감 예약에 대해 생성하지 않는다', () => {
  for (const condition of ['global', 'individual', 'past']) {
    const s = fixture();
    if (condition === 'global') s.customerMessages.config.enabled = false;
    saveReservation(
      s,
      manager,
      {
        ...current(s),
        guests: 9,
        ...(condition === 'individual' ? { smsEnabled: false } : {}),
        ...(condition === 'past' ? { date: '2026-09-30' } : {}),
      },
      at + 1000,
    );
    assert.equal(s.customerMessages.jobs.length, 1);
  }
});

test('수동 문자는 자동 발송이 꺼져도 명시적인 요청으로만 한 번 접수한다', async () => {
  const s = fixture();
  s.customerMessages.config.enabled = false;
  s.reservations[0].smsEnabled = false;
  const body = manual(s);
  queueManualReservationMessage(s, manager, body, true, at + 61000);
  queueManualReservationMessage(s, manager, body, true, at + 61001);
  assert.equal(s.customerMessages.jobs.length, 2);
  assert.throws(
    () =>
      queueManualReservationMessage(s, manager, manual(s), true, at + 61002),
    /1분/,
  );
  const plan = reminderPlan(s, at + 61003).find((p) => p.days === 'manual');
  assert.equal(isCustomerMessageDue(plan, false, at + 61003, input.id), true);
  const claim = claimCustomerReminder(s, at + 61003, input.id);
  assert.equal(claim.days, 'manual');
  assert.equal(claimCustomerReminder(s, at + 61004, input.id), null);
  let calls = 0;
  const result = await sendCustomerSms(
    {
      DELIVERY_ENABLED: 'true',
      SOLAPI_API_KEY: 'test',
      SOLAPI_API_SECRET: 'test',
      SMS_SENDER: '0212345678',
    },
    claim,
    async (_url, options) => {
      calls++;
      const payload = JSON.parse(options.body);
      assert.equal(payload.messages.length, 1);
      assert.equal(payload.messages[0].to, input.phone);
      assert.equal(payload.messages[0].text.match(/https?:\/\//g).length, 1);
      return Response.json({
        groupInfo: { groupId: 'test', count: { registeredSuccess: 1 } },
        failedMessageList: [],
      });
    },
  );
  completeCustomerReminder(s, claim, result, at + 61005);
  assert.equal(calls, 1);
  queueManualReservationMessage(s, manager, body, true, at + 122000);
  assert.equal(claimCustomerReminder(s, at + 122001, input.id), null);
});

test('수동 발송 권한·연결·최신 예약·전화번호 검사와 발송 중 보호', () => {
  const s = fixture();
  for (const role of ['employee', 'newcomer', 'tablet'])
    assert.throws(() =>
      queueManualReservationMessage(s, { role }, manual(s), true, at + 61000),
    );
  assert.throws(
    () =>
      queueManualReservationMessage(s, manager, manual(s), false, at + 61000),
    /연결/,
  );
  assert.throws(
    () =>
      queueManualReservationMessage(
        s,
        manager,
        { ...manual(s), revision: 0 },
        true,
        at + 61000,
      ),
    /변경/,
  );
  assert.throws(() =>
    queueManualReservationMessage(
      s,
      manager,
      manual(s, 'bad'),
      true,
      at + 61000,
    ),
  );
  queueManualReservationMessage(s, manager, manual(s), true, at + 61000);
  claimCustomerReminder(s, at + 61001, input.id);
  assert.throws(
    () =>
      saveReservation(
        s,
        manager,
        { ...current(s), phone: '01099999999' },
        at + 61002,
      ),
    /발송 중/,
  );
  assert.throws(
    () =>
      removeReservation(s, manager, { id: input.id, revision: 1 }, at + 61002),
    /발송 중/,
  );
  const invalid = fixture();
  invalid.reservations[0].phone = '';
  assert.throws(
    () =>
      queueManualReservationMessage(
        invalid,
        manager,
        manual(invalid),
        true,
        at + 61000,
      ),
    /휴대폰/,
  );
});

test('취소한 예약·변경 전 수동 문자는 발송하지 않고 결과 불명은 자동 재발송하지 않는다', () => {
  const s = fixture();
  queueManualReservationMessage(s, manager, manual(s), true, at + 61000);
  saveReservation(
    s,
    manager,
    { ...current(s), phone: '01087654321' },
    at + 62000,
  );
  assert.ok(
    !reminderPlan(s, at + 62001).some(
      (p) => p.days === 'manual' && p.status === 'pending',
    ),
  );
  const job = claimCustomerReminder(s, at + 62001, input.id);
  assert.equal(job.phone, '01087654321');
  assert.equal(claimCustomerReminder(s, at + 182002, input.id), null);
  assert.equal(
    s.customerMessages.jobs.find((j) => j.id === job.id).status,
    'unknown',
  );
  assert.throws(() =>
    retryCustomerReminder(
      s,
      manager,
      { id: job.id, attemptId: job.attemptId },
      at + 182003,
    ),
  );
  removeReservation(s, manager, { id: input.id, revision: 2 }, at + 182004);
  assert.equal(reminderPlan(s, at + 182005).length, 0);
});

test('확정 실패한 수동 문자는 자동 발송이 꺼져도 한 번 재시도할 수 있다', () => {
  const s = fixture();
  s.customerMessages.config.enabled = false;
  queueManualReservationMessage(s, manager, manual(s), true, at + 61000);
  const a = claimCustomerReminder(s, at + 61001, input.id);
  completeCustomerReminder(s, a, { status: 'failed' }, at + 61002);
  retryCustomerReminder(
    s,
    manager,
    { id: a.id, attemptId: a.attemptId },
    at + 61003,
  );
  const b = claimCustomerReminder(s, at + 61004, input.id);
  assert.notEqual(a.attemptId, b.attemptId);
  assert.equal(claimCustomerReminder(s, at + 61005, input.id), null);
});

test('여러 테이블 예약은 하나의 ID·인원·고객 링크·등록 문자로 관리한다', () => {
  const s = {
    customerMessages: {
      config: { ...defaultMessageConfig(), enabled: true },
      jobs: [],
    },
  };
  saveReservation(s, manager, { ...input, tableIds: [3, 1, 2, 2] }, at);
  saveReservation(s, manager, { ...input, tableIds: [2, 3, 1] }, at + 1);
  assert.equal(s.reservations.length, 1);
  const view = reservationSnapshot(s, manager);
  assert.deepEqual(reservationTables(view[0]), [1, 2, 3]);
  assert.equal(
    view.reduce((sum, r) => sum + r.guests, 0),
    8,
  );
  for (const table of [1, 2, 3])
    assert.equal(
      view.filter((r) => reservationTables(r).includes(table)).length,
      1,
    );
  assert.equal(
    reminderPlan(s, at).filter((p) => p.days === 'created').length,
    1,
  );
  const token = s.reservations[0].detailsToken;
  saveReservation(
    s,
    manager,
    { ...current(s), tableId: 4, tableIds: [4, 7] },
    at + 2,
  );
  assert.equal(s.reservations[0].detailsToken, token);
  assert.equal(s.customerMessages.jobs.length, 0);
  removeReservation(s, manager, { id: input.id, revision: 2 }, at + 3);
  assert.equal(s.reservations.length, 0);
});

test('기존 단일 테이블 예약을 보존하고 잘못된 목록·구버전의 다중 테이블 손실을 차단한다', () => {
  assert.deepEqual(reservationTables({ tableId: 4 }), [4]);
  for (const tableIds of [[], [1, 5], [1, 6], [2], ['1'], null, '1,2']) {
    // Missing/null is a legacy request; an explicit null should be rejected.
    assert.throws(() =>
      saveReservation({}, manager, { ...input, tableIds }, at),
    );
  }
  const s = fixture();
  saveReservation(s, manager, { ...current(s), tableIds: [1, 2] }, at + 100);
  const legacy = current(s);
  delete legacy.tableIds;
  saveReservation(s, manager, { ...legacy, memo: 'legacy memo' }, at + 101);
  assert.deepEqual(s.reservations[0].tableIds, [1, 2]);
  assert.throws(
    () =>
      saveReservation(
        s,
        manager,
        { ...legacy, revision: 3, tableId: 3 },
        at + 102,
      ),
    /새로고침/,
  );
});
