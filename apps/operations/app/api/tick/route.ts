import { changeStore, readScreenStore, runtime } from '@/lib/store';
import { tick } from '@/lib/service';
import { flushPush } from '@/integrations/push/web-push';
import { equal } from '@/lib/security';
import { respond } from '@/lib/transport';
import { pruneCustomerReminders, migrateRecipientLinks } from '@/domain/customers/customer-reminders.mjs';
import { flushCustomerMessages } from '@/lib/customer-messages';
import { flushCustomerBroadcasts } from '@/lib/customer-broadcasts';
import { pushHealth } from '@/domain/notifications/push-health.mjs';
import { flushEmploymentCleanup } from '@/lib/employment';

// Read-only diagnostics under the same server credential as the scheduler.
// GET must never tick the store or send a message.
export async function GET(request: Request) {
  const expected = runtime().SCHEDULER_SECRET;
  if (
    !expected ||
    !equal(request.headers.get('authorization') || '', `Bearer ${expected}`)
  )
    return respond({ error: 'Unauthorized' }, 401);
  const { value } = await readScreenStore();
  return respond({
    ...pushHealth(value),
    configured: !!runtime().VAPID_PUBLIC_KEY && !!runtime().VAPID_PRIVATE_KEY,
  });
}
export async function POST(request: Request) {
  const expected = runtime().SCHEDULER_SECRET;
  if (
    !expected ||
    !equal(request.headers.get('authorization') || '', `Bearer ${expected}`)
  )
    return respond({ error: 'Unauthorized' }, 401);
  try {
    await changeStore((s) => {
      migrateRecipientLinks(s);
      pruneCustomerReminders(s);
      tick(s);
      s.schedulerSeenAt = Date.now();
    });
    await Promise.all([
      flushPush(),
      flushCustomerMessages(),
      flushCustomerBroadcasts(),
      flushEmploymentCleanup(),
    ]);
    return respond({ ok: true });
  } catch {
    return respond({ error: '예약 실행에 실패했어요.' }, 503);
  }
}
