import { needsCalendarSync } from '@/domain/calendar/work-calendar.mjs';
import { workdayDate } from '@/domain/assignments/rotation.mjs';
import { needsAutomaticSchedule } from '@/domain/notifications/schedule-notifications.mjs';
import { after } from 'next/server';
import { flushPush } from '@/integrations/push/web-push';
import { changeStore, readScreenStore } from '@/lib/store';
import { sessionUser, snapshot, tick } from '@/lib/service';
import { tokenFrom, respond } from '@/lib/transport';
import { digest } from '@/lib/security';
import { screenPayload } from '@/domain/storage/state-fingerprint.mjs';
import { smsConnected } from '@/integrations/sms/sms-provider.mjs';
import { runtime } from '@/lib/store';
export async function GET(request: Request) {
  try {
    const token = tokenFrom(request),
      initial = await readScreenStore();
    if (!sessionUser(initial.value, token))
      return respond({
        authenticated: false,
        setupRequired: initial.value.users.length === 0,
      });
    const needsTick =
      initial.value.reservations.some((r: any) => !r.detailsToken) ||
      (smsConnected(runtime()) &&
        (!initial.value.migrations?.reservationSmsFourStages20260928 ||
          !initial.value.migrations?.reservationSmsCustomerPhone20260929)) ||
      initial.value.shift.date !== workdayDate() ||
      needsCalendarSync(initial.value) ||
      needsAutomaticSchedule(initial.value);
    const current = needsTick ? await changeStore((s) => tick(s)) : initial;
    if (needsTick) after(() => flushPush());
    const user = sessionUser(current.value, token);
    if (!user) return respond({ authenticated: false });
    const value = {
      ...snapshot(current.value, user, token),
      revision: current.revision,
    };
    const etag = '"' + digest(screenPayload(value)) + '"';
    const headers = {
      ETag: etag,
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
      'X-Server-Time': String(value.now),
    };
    if (request.headers.get('if-none-match') === etag)
      return new Response(null, { status: 304, headers });
    return respond(value, 200, headers);
  } catch {
    return respond(
      { error: '매장 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.' },
      503,
    );
  }
}
