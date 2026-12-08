import { readScreenStore } from '@/lib/store';
import { sessionUser } from '@/lib/service';
import { tokenFrom, respond } from '@/lib/transport';
import { isManager } from '@/domain/accounts/access.mjs';
import { attendanceMonth } from '@/domain/attendance/attendance-ledger.mjs';
import { workHistory } from '@/domain/attendance/workforce.mjs';

export async function GET(request: Request) {
  try {
    const { value } = await readScreenStore('office');
    const actor = sessionUser(value, tokenFrom(request));
    if (!isManager(actor))
      return respond(
        { error: '관리자만 근무 기록을 조회할 수 있습니다.' },
        403,
      );
    const params = new URL(request.url).searchParams;
    if (params.has('month')) {
      const month = params.get('month') || '';
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
        return respond({ error: '조회할 연월을 확인하세요.' }, 400);
      return respond({ month, records: attendanceMonth(value, month) });
    }
    const userId = params.get('userId') || '';
    if (!value.users.some((user) => user.id === userId))
      return respond({ error: '직원을 찾을 수 없습니다.' }, 404);
    return respond({
      records: workHistory(value)[userId] || [],
      retention: 30,
    });
  } catch {
    return respond({ error: '근무 기록을 불러오지 못했습니다.' }, 503);
  }
}
