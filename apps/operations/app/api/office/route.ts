import { readScreenStore } from '@/lib/store';
import { sessionUser } from '@/lib/service';
import { respond, tokenFrom } from '@/lib/transport';
import { canAccessOffice, officeSnapshot } from '@/domain/office/office-access.mjs';

export async function GET(request: Request) {
  try {
    const { value } = await readScreenStore('office');
    const user = sessionUser(value, tokenFrom(request));
    if (!user)
      return respond({ error: '진심우 계정으로 로그인해 주세요.' }, 401);
    if (!canAccessOffice(user))
      return respond(
        { error: '관리자·손CEO·개발자만 접근할 수 있습니다.' },
        403,
      );
    return respond(officeSnapshot(value, user));
  } catch {
    return respond(
      { error: '스케줄을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.' },
      503,
    );
  }
}
