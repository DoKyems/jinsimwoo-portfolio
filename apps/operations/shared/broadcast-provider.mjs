/** @returns {Promise<{ sms: number, lms: number, balance: number, points: number, available: number }>} */
export async function readBroadcastQuote(_env) {
  throw new Error('로컬 데모에서는 문자 단가를 조회할 수 없습니다.');
}

export async function sendBroadcastBatch(_env, claim) {
  return claim.phones.map(() => ({
    status: 'failed',
    reason: '로컬 데모에서는 문자를 발송할 수 없습니다.',
  }));
}
