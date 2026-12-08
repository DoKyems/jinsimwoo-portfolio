import { smsConnected } from './sms-provider.mjs';
async function request(env, path, body, fetcher = fetch) {
  if (!smsConnected(env)) throw Error('문자 발송 연결이 필요합니다.');
  const date = new Date().toISOString(),
    salt = crypto.randomUUID().replaceAll('-', '');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.SOLAPI_API_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = Array.from(
    new Uint8Array(
      await crypto.subtle.sign(
        'HMAC',
        key,
        new TextEncoder().encode(date + salt),
      ),
    ),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
  const response = await fetcher('https://api.solapi.com' + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `HMAC-SHA256 apiKey=${env.SOLAPI_API_KEY}, date=${date}, salt=${salt}, signature=${signature}`,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return {
    status: response.status,
    data: await response.json().catch(() => null),
  };
}
export async function readBroadcastQuote(env, fetcher = fetch) {
  const [price, cash] = await Promise.all([
    request(
      env,
      '/pricing/v1/messaging?countryId=82&serviceMethod=MT',
      null,
      fetcher,
    ),
    request(env, '/cash/v1/balance', null, fetcher),
  ]);
  if (price.status !== 200 || cash.status !== 200)
    throw Error(
      '솔라피 단가·잔액 조회에 실패했습니다. API 연결과 허용 IP를 확인하세요.',
    );
  const { sms, lms } = price.data || {},
    { balance, point } = cash.data || {};
  if (
    ![sms, lms, balance, point].every(
      (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0,
    )
  )
    throw Error('솔라피 단가·잔액 응답을 확인하지 못했습니다.');
  return { sms, lms, balance, points: point, available: balance + point };
}
export async function sendBroadcastBatch(env, claim, fetcher = fetch) {
  const all = (status, reason) => claim.phones.map(() => ({ status, reason }));
  try {
    const result = await request(
      env,
      '/messages/v4/send-many/detail',
      {
        messages: claim.phones.map((phone, i) => ({
          to: phone,
          from: env.SMS_SENDER,
          text: claim.text,
          type: claim.type,
          autoTypeDetect: false,
          customFields: {
            broadcastId: claim.campaignId,
            batchId: claim.batchId,
            recipientIndex: String(i),
          },
        })),
        showMessageList: true,
        allowDuplicates: false,
      },
      fetcher,
    );
    if (result.status >= 400 && result.status < 500 && result.status !== 408)
      return all('failed', `발송 업체 요청 거절 (${result.status})`);
    if (result.status < 200 || result.status >= 300 || !result.data)
      return all('unknown', '발송 결과 확인 필요');
    const { failedMessageList = [], messageList = [], groupInfo } = result.data;
    if (
      failedMessageList.length === 0 &&
      groupInfo?.groupId &&
      groupInfo.count?.registeredSuccess === claim.phones.length
    )
      return all('accepted');
    return claim.phones.map((phone, i) => {
      const matches = (r) =>
        r.customFields?.recipientIndex === String(i) || r.to === phone;
      const failed = failedMessageList.find(matches);
      if (failed)
        return {
          status: 'failed',
          reason: `접수 실패 (${String(failed.statusCode || '').slice(0, 20)})`,
        };
      const accepted = messageList.find(matches);
      if (accepted && String(accepted.statusCode) === '2000')
        return { status: 'accepted' };
      return { status: 'unknown', reason: '발송 결과 확인 필요' };
    });
  } catch {
    return all('unknown', '응답 확인 필요 · 자동 재발송 안 함');
  }
}
