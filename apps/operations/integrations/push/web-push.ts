import webpush from 'web-push';
import { changeStore, readStore, runtime, type Store } from '../../lib/store';
import { relevantNotice } from '@/domain/notifications/notifications.mjs';
import { applyPushResults } from '@/domain/notifications/push-results.mjs';
import { noticeExpiresAt, noticeIsFresh } from '@/domain/notifications/notice-lifetime.mjs';
export function validSubscription(input: any) {
  const url = new URL(input?.endpoint);
  const host = url.hostname;
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    !(
      host.endsWith('.push.apple.com') ||
      host === 'web.push.apple.com' ||
      host === 'fcm.googleapis.com' ||
      host.endsWith('.notify.windows.com') ||
      host.endsWith('.push.services.mozilla.com')
    )
  )
    throw new Error('지원하는 알림 주소가 아니에요.');
  if (
    !/^[A-Za-z0-9_-]{80,120}$/.test(input.keys?.p256dh) ||
    !/^[A-Za-z0-9_-]{20,30}$/.test(input.keys?.auth)
  )
    throw new Error('알림 등록 정보를 확인해 주세요.');
  return {
    endpoint: url.href,
    keys: { p256dh: input.keys.p256dh, auth: input.keys.auth },
  };
}
export async function flushPush() {
  const e = runtime();
  if (e.DELIVERY_ENABLED !== 'true' || !e.VAPID_PUBLIC_KEY || !e.VAPID_PRIVATE_KEY) return;
  const claimed = await changeStore((s) => {
    s.outbox = s.outbox.filter(
      (x) => x.noticeId && noticeIsFresh(x) && x.attempts < 4,
    );
    const jobs = s.outbox
      .filter(
        (x) =>
          !x.sent &&
          x.leaseUntil < Date.now() &&
          noticeIsFresh(x) &&
          x.attempts < 4,
      )
      .slice(0, 20);
    for (const job of jobs) {
      job.leaseUntil = Date.now() + 30000;
      job.attempts++;
    }
    return jobs;
  });
  if (!claimed.result.length) return;
  // One fresh authorization snapshot per delivery batch, not one full database
  // read per recipient. Each recipient still checks role, session and notice.
  const current = (await readStore()).value;
  const results = await Promise.all(
    claimed.result.map(async (job) => {
      const result = {
        id: job.id,
        attempts: job.attempts,
        leaseUntil: job.leaseUntil,
        subscriptionId: job.subscriptionId,
      };
      try {
        const subscription = current.subscriptions.find(
          (x) => x.id === job.subscriptionId,
        );
        const notice = current.notices.find((n) => n.id === job.noticeId);
        if (
          !subscription ||
          !notice ||
          !noticeIsFresh(notice) ||
          !relevantNotice(current, notice, subscription.userId) ||
          !current.sessions.some(
            (x) =>
              x.userId === subscription.userId &&
              x.hash === subscription.sessionHash &&
              x.expiresAt > Date.now(),
          )
        ) {
          return { ...result, status: 'skipped' };
        }
        const request = webpush.generateRequestDetails(
          subscription.data,
          JSON.stringify({
            title: job.title,
            body: job.body,
            eventId: job.eventId,
            kind: job.kind,
            at: job.at,
            expiresAt: noticeExpiresAt(job),
            url: '/',
          }),
          {
            TTL: Math.max(
              0,
              Math.ceil((noticeExpiresAt(job) - Date.now()) / 1000),
            ),
            urgency: 'high',
            // Keep distinct reservation and check-in events; one employee's
            // arrival must not replace another arrival or an assignment alert.
            ...(['reservation-manager', 'attendance-activity'].includes(
              job.kind,
            )
              ? {}
              : { topic: 'jinsimwoo-rotation' }),
            vapidDetails: {
              subject: e.APP_ORIGIN,
              publicKey: e.VAPID_PUBLIC_KEY,
              privateKey: e.VAPID_PRIVATE_KEY,
            },
          },
        );
        // Do not forward push credentials through redirects. Workers requires manual mode.
        const response = await fetch(request.endpoint, {
          method: 'POST',
          headers: request.headers as HeadersInit,
          body: request.body as any,
          redirect: 'manual',
          signal: AbortSignal.timeout(10000),
        });
        if (response.status === 404 || response.status === 410) {
          return { ...result, status: 'expired', httpStatus: response.status };
        }
        return {
          ...result,
          status: response.ok ? 'sent' : 'failed',
          httpStatus: response.status,
        };
      } catch {
        return { ...result, status: 'failed' };
      }
    }),
  );
  await changeStore((s) => applyPushResults(s, results));
}
