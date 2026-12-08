import test from 'node:test';
import assert from 'node:assert/strict';
import {
  broadcastRecipients,
  prepareBroadcast,
  startBroadcast,
  claimBroadcast,
  completeBroadcast,
  cancelBroadcast,
  setBroadcastBlocked,
  broadcastSnapshot,
  broadcastText,
} from '../../domain/customers/customer-broadcasts.mjs';
import {
  configureRequestedReminders,
  reminderPlan,
  defaultMessageConfig,
} from '../../domain/customers/customer-reminders.mjs';
import {
  readBroadcastQuote,
  sendBroadcastBatch,
} from '../../integrations/sms/broadcast-provider.mjs';
const actor = { id: 'manager', name: '관리자', role: 'manager' },
  pricing = { sms: 20, lms: 50 },
  now = Date.parse('2026-09-28T20:00:00+09:00');
const env = {
  DELIVERY_ENABLED: 'true',
  SOLAPI_API_KEY: 'fixture-key',
  SOLAPI_API_SECRET: 'fixture-secret',
  SMS_SENDER: '01000000000',
};
function fixture(n = 2) {
  return {
    users: [structuredClone(actor)],
    customers: Array.from({ length: n }, (_, i) => ({
      name: `고객${i}`,
      phone: `010${String(i).padStart(8, '0')}`,
    })),
    reservations: [],
  };
}
function queue(s = fixture()) {
  const d = prepareBroadcast(s, actor, '운영 안내입니다.', pricing, now);
  startBroadcast(s, actor, d.id, pricing, 1000000, now);
  return s;
}
test('전화번호로 중복 제거하고 잘못된 번호와 수신 제외 번호를 제외한다', () => {
  const s = fixture();
  s.customers.push({ phone: '010-0000-0000' }, { phone: '021234567' });
  s.reservations.push({ phone: '+821000000000' }, { phone: '01099999999' });
  setBroadcastBlocked(s, actor, { phone: '01099999999', blocked: true }, now);
  const r = broadcastRecipients(s);
  assert.equal(r.total, 2);
  assert.equal(r.duplicates, 2);
  assert.equal(r.invalid, 1);
  assert.equal(r.excluded, 1);
});
test('미리보기는 발송하지 않고 서버 단가로 비용을 산정한다', () => {
  const s = fixture(),
    d = prepareBroadcast(s, actor, '안내', pricing, now);
  assert.equal(d.total, 2);
  assert.equal(d.estimatedCost, 40);
  assert.equal(d.text, '[진심우]\n안내');
  assert.equal(claimBroadcast(s, now), null);
  assert.equal(broadcastText('[진심우] 영업 안내'), '[진심우] 영업 안내');
  assert.throws(() => broadcastText('가'.repeat(1001)));
});
test('직원은 미리보기·발송·제외번호 관리·조회에 접근할 수 없다', () => {
  const s = fixture(),
    employee = { id: 'employee', role: 'employee' };
  for (const operation of [
    () => prepareBroadcast(s, employee, '안내', pricing),
    () => startBroadcast(s, employee, 'id', pricing, 100),
    () =>
      setBroadcastBlocked(s, employee, { phone: '01012345678', blocked: true }),
    () => broadcastSnapshot(s, employee),
  ])
    assert.throws(operation, /관리자/);
});
test('잔액 부족, 만료, 명단 또는 단가 변경 시 재확인이 필요하다', () => {
  const s = fixture(),
    d = prepareBroadcast(s, actor, '안내', pricing, now);
  assert.throws(() => startBroadcast(s, actor, d.id, pricing, 1, now), /잔액/);
  assert.throws(
    () => startBroadcast(s, actor, d.id, pricing, 1000, now + 600001),
    /시간/,
  );
  assert.throws(
    () => startBroadcast(s, actor, d.id, { sms: 21, lms: 50 }, 1000, now),
    /단가/,
  );
  s.customers.push({ phone: '01077777777' });
  assert.throws(
    () => startBroadcast(s, actor, d.id, pricing, 1000, now),
    /명단/,
  );
});
test('다른 관리자의 미리보기를 사용하지 못하고 중복 최종 요청은 한 번만 큐에 넣는다', () => {
  const s = fixture(),
    d = prepareBroadcast(s, actor, '안내', pricing, now);
  assert.throws(() =>
    startBroadcast(s, { ...actor, id: 'other' }, d.id, pricing, 1000, now),
  );
  assert.equal(
    startBroadcast(s, actor, d.id, pricing, 1000, now).alreadyStarted,
    false,
  );
  assert.equal(
    startBroadcast(s, actor, d.id, pricing, 1000, now).alreadyStarted,
    true,
  );
  const claim = claimBroadcast(s, now);
  assert.equal(claimBroadcast(s, now), null);
  completeBroadcast(
    s,
    claim,
    claim.phones.map(() => ({ status: 'accepted' })),
    now,
  );
  assert.equal(
    startBroadcast(s, actor, d.id, pricing, 1000, now).alreadyStarted,
    true,
  );
  assert.equal(s.customerBroadcasts.active, null);
});
test('500명씩 영속 큐를 처리하며 완료 이력에는 원문 전화번호를 남기지 않는다', () => {
  const s = queue(fixture(1001));
  let rounds = 0;
  for (;;) {
    const c = claimBroadcast(s, now);
    if (!c) break;
    assert.ok(c.phones.length <= 500);
    completeBroadcast(
      s,
      c,
      c.phones.map(() => ({ status: 'accepted' })),
      now,
    );
    rounds++;
  }
  assert.equal(rounds, 3);
  assert.equal(s.customerBroadcasts.history[0].accepted, 1001);
  assert.equal(s.customerBroadcasts.active, null);
  assert.equal(
    JSON.stringify(s.customerBroadcasts.history).includes('01000000000'),
    false,
  );
});
test('취소는 미접수 인원만 중단하고 이미 요청 중인 결과는 보존한다', () => {
  const s = queue(fixture(501)),
    c = claimBroadcast(s, now);
  cancelBroadcast(s, actor, c.campaignId, now);
  assert.equal(s.customerBroadcasts.active.cancelled, 1);
  completeBroadcast(
    s,
    c,
    c.phones.map(() => ({ status: 'accepted' })),
    now,
  );
  const h = s.customerBroadcasts.history[0];
  assert.equal(h.accepted, 500);
  assert.equal(h.cancelled, 1);
  assert.equal(h.status, 'cancelled');
});
test('발송 응답을 잃으면 자동 재전송하지 않고 다음 대상만 처리한다', () => {
  const s = queue(fixture(501)),
    first = claimBroadcast(s, now);
  const second = claimBroadcast(s, now + 120001);
  assert.equal(second.phones.length, 1);
  assert.ok(!first.phones.includes(second.phones[0]));
  completeBroadcast(
    s,
    first,
    first.phones.map(() => ({ status: 'accepted' })),
    now + 120002,
  );
  assert.equal(s.customerBroadcasts.active.unknown, 500);
  completeBroadcast(s, second, [{ status: 'accepted' }], now + 120003);
  assert.equal(s.customerBroadcasts.history[0].unknown, 500);
  assert.equal(s.customerBroadcasts.history[0].accepted, 1);
});
test('발송 전에 변경된 권한과 수신 제외를 다시 확인한다', () => {
  const s = queue();
  setBroadcastBlocked(
    s,
    actor,
    { phone: s.customers[0].phone, blocked: true },
    now,
  );
  const c = claimBroadcast(s, now);
  assert.equal(c.phones.length, 1);
  completeBroadcast(s, c, [{ status: 'accepted' }], now);
  assert.equal(s.customerBroadcasts.history[0].skipped, 1);
  const t = queue();
  t.users[0].disabled = true;
  assert.equal(claimBroadcast(t, now), null);
  assert.equal(t.customerBroadcasts.history[0].cancelled, 2);
});
test('새 예약 안내 시각을 한 번만 적용하고 관리자 후속 설정은 보존한다', () => {
  const s = fixture();
  s.migrations = { reservationSmsTimes20260928: true };
  assert.equal(configureRequestedReminders(s, false, now), false);
  assert.equal(configureRequestedReminders(s, true, now), true);
  assert.deepEqual(s.customerMessages.config.times, {
    7: '12:00',
    1: '14:00',
    0: '15:00',
  });
  assert.equal(s.customerMessages.config.enabled, true);
  s.customerMessages.config.enabled = false;
  s.customerMessages.config.times[7] = '13:00';
  assert.equal(configureRequestedReminders(s, true, now + 1000), false);
  assert.equal(s.customerMessages.config.enabled, false);
  assert.equal(s.customerMessages.config.times[7], '13:00');
  assert.equal(defaultMessageConfig().enabled, false);
});
test('요청한 시각을 한국시간으로 계산하고 과거 안내를 몰아서 보내지 않는다', () => {
  const s = fixture();
  configureRequestedReminders(s, true, now);
  s.reservations = [
    {
      id: 'booking',
      date: '2026-10-10',
      time: '18:00',
      phone: '01012345678',
      smsEnabled: true,
      smsEnabledAt: now,
      createdAt: now,
      name: '고객',
      guests: 2,
    },
  ];
  assert.deepEqual(
    reminderPlan(s, now).map((p) => new Date(p.dueAt).toISOString()),
    [
      '2026-10-03T03:00:00.000Z',
      '2026-10-09T05:00:00.000Z',
      '2026-10-10T06:00:00.000Z',
    ],
  );
  s.reservations[0].date = '2026-09-29';
  assert.equal(reminderPlan(s, now).length, 1);
});
test('단가 및 잔액은 읽기 전용 API로 확인한다', async () => {
  const quote = await readBroadcastQuote(env, async (url, options) => {
    assert.equal(options.method, 'GET');
    assert.ok(options.headers.Authorization.startsWith('HMAC-SHA256 '));
    return Response.json(
      url.includes('pricing')
        ? { sms: 18, lms: 45 }
        : { balance: 100, point: 300 },
    );
  });
  assert.equal(quote.available, 400);
  assert.equal(quote.sms, 18);
  await assert.rejects(
    () =>
      readBroadcastQuote(env, async () => new Response('{}', { status: 403 })),
    /실패/,
  );
});
test('업체 전체 접수·부분 실패·불확실 응답을 구분한다', async () => {
  const c = claimBroadcast(queue(), now);
  const success = await sendBroadcastBatch(env, c, async (_, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.allowDuplicates, false);
    assert.equal(body.messages.length, 2);
    assert.equal(body.messages[0].type, 'SMS');
    return Response.json({
      groupInfo: { groupId: 'group', count: { registeredSuccess: 2 } },
    });
  });
  assert.deepEqual(
    success.map((r) => r.status),
    ['accepted', 'accepted'],
  );
  const partial = await sendBroadcastBatch(env, c, async () =>
    Response.json({
      failedMessageList: [{ to: c.phones[0], statusCode: '3040' }],
      messageList: [
        { customFields: { recipientIndex: '1' }, statusCode: '2000' },
      ],
    }),
  );
  assert.deepEqual(
    partial.map((r) => r.status),
    ['failed', 'accepted'],
  );
  for (const status of [408, 500]) {
    const result = await sendBroadcastBatch(
      env,
      c,
      async () => new Response('{}', { status }),
    );
    assert.ok(result.every((r) => r.status === 'unknown'));
  }
  const failed = await sendBroadcastBatch(
    env,
    c,
    async () => new Response('{}', { status: 403 }),
  );
  assert.ok(failed.every((r) => r.status === 'failed'));
});
