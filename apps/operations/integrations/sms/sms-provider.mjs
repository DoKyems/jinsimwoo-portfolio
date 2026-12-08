// Server-only adapter. API secrets never enter application snapshots or logs.
export const smsConnected = (env) =>
  !!(
    env.DELIVERY_ENABLED === 'true' &&
    env.SOLAPI_API_KEY &&
    env.SOLAPI_API_SECRET &&
    /^\d{8,11}$/.test(env.SMS_SENDER || '')
  );
export async function sendCustomerSms(env, message, fetcher = fetch) {
  if (!smsConnected(env)) throw Error('문자 발송 업체 연결이 필요합니다.');
  if (
    typeof message.text !== 'string' ||
    [...message.text].reduce(
      (n, c) => n + (c.codePointAt(0) > 127 ? 2 : 1),
      0,
    ) > 2000
  )
    return {
      status: 'failed',
      reason: '치환된 문자 내용이 너무 깁니다. 안내 문구를 줄이세요.',
    };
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
  try {
    const response = await fetcher(
      'https://api.solapi.com/messages/v4/send-many/detail',
      {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `HMAC-SHA256 apiKey=${env.SOLAPI_API_KEY}, date=${date}, salt=${salt}, signature=${signature}`,
        },
        body: JSON.stringify({
          messages: [
            {
              to: message.phone,
              from: env.SMS_SENDER,
              text: message.text,
              // Keep the full reservation text and its link in one long message.
              type: 'LMS',
              autoTypeDetect: false,
              ...(message.subject
                ? { subject: String(message.subject).slice(0, 30) }
                : {}),
              customFields: { reminderId: message.id },
            },
          ],
          showMessageList: true,
          allowDuplicates: false,
        }),
      },
    );
    const data = await response.json().catch(() => null);
    if (response.status >= 400 && response.status < 500)
      return {
        status: 'failed',
        reason: `발송 업체 요청 거절 (${response.status})`,
      };
    if (!response.ok || !data)
      return { status: 'unknown', reason: '발송 결과 확인 필요' };
    if (data.failedMessageList?.length)
      return {
        status: 'failed',
        reason: '발송 업체 접수 실패',
        providerCode: String(data.failedMessageList[0].statusCode || '').slice(
          0,
          30,
        ),
      };
    if (
      data.groupInfo?.count?.registeredSuccess === 1 &&
      data.groupInfo?.groupId
    )
      return {
        status: 'accepted',
        groupId: data.groupInfo.groupId,
        messageId: data.messageList?.[0]?.messageId || null,
      };
    return { status: 'unknown', reason: '발송 결과 확인 필요' };
  } catch {
    return {
      status: 'unknown',
      reason: '응답을 받지 못했습니다. 발송 내역을 확인하세요.',
    };
  }
}
