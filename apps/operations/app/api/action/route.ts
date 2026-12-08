import { changeStore, rateLimit } from '@/lib/store';
import { action } from '@/lib/service';
import { flushPush } from '@/integrations/push/web-push';
import { flushCustomerMessages } from '@/lib/customer-messages';
import { respond, sameOrigin, tokenFrom } from '@/lib/transport';
import { sessionCookie } from '@/domain/accounts/sessions.mjs';
import { after } from 'next/server';
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const raw = await request.text();
    if (raw.length > 40000)
      return respond({ error: '요청 내용이 너무 커요.' }, 413);
    const body = JSON.parse(raw);
    const limited = [
      'setup',
      'login',
      'join',
      'recover-by-phone',
      'my-phone',
      'my-profile',
      'reset-password',
      'password',
      'activate-manager',
      'test-push',
      'notify-staff',
      'notify-change',
      'customer-message-retry',
      'reservation-message-send',
    ].includes(body.type);
    if (limited)
      await rateLimit(
        `${request.headers.get('cf-connecting-ip') || 'local'}:${body.type}`,
        ['test-push', 'recover-by-phone'].includes(body.type)
          ? 5
          : ['notify-staff', 'notify-change'].includes(body.type)
            ? 60
            : 15,
      );
    const { result } = await changeStore((s) =>
      action(s, tokenFrom(request), body),
    );
    const r = result as any,
      headers: Record<string, string> = {};
    if (r.issued) {
      headers['Set-Cookie'] = sessionCookie(
        r.issued,
        r.session?.autoLogin === true,
        new URL(request.url).protocol === 'https:',
      );
      delete r.issued;
    }
    if (r.loggedOut)
      headers['Set-Cookie'] =
        'jw_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
    if (
      [
        'test-push',
        'schedule-add',
        'schedule-time',
        'schedule-apply',
        'table',
        'attendance',
        'self-attendance',
        'notify-staff',
        'notify-change',
        'reservation-save',
        'reservation-remove',
      ].includes(body.type)
    )
      after(() => flushPush());
    if (['reservation-save', 'reservation-message-send'].includes(body.type))
      after(() => flushCustomerMessages(body.id));
    if (body.type === 'customer-message-retry')
      after(() => flushCustomerMessages());
    return respond(r, 200, headers);
  } catch (error) {
    return respond(
      {
        error:
          error instanceof Error ? error.message : '요청을 처리하지 못했어요.',
      },
      400,
    );
  }
}
