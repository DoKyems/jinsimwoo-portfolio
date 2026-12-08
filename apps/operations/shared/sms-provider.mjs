// Local portfolio builds have no delivery transport.
export const smsConnected = (_env) => false;

export async function sendCustomerSms(_env, _message) {
  return { status: 'failed', reason: '로컬 데모에서는 문자를 발송할 수 없습니다.' };
}
