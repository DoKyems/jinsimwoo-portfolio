import { after } from 'next/server';
import { changeStore, readStore, runtime, rateLimit } from '@/lib/store';
import { sessionUser } from '@/lib/service';
import { respond, sameOrigin, tokenFrom } from '@/lib/transport';
import { requireManager } from '@/domain/accounts/access.mjs';
import {
  broadcastSnapshot,
  prepareBroadcast,
  startBroadcast,
  cancelBroadcast,
  setBroadcastBlocked,
} from '@/domain/customers/customer-broadcasts.mjs';
import { smsConnected } from '@/integrations/sms/sms-provider.mjs';
import { readBroadcastQuote } from '@/integrations/sms/broadcast-provider.mjs';
import { flushCustomerBroadcasts } from '@/lib/customer-broadcasts';
export async function GET(request: Request) {
  try {
    const { value } = await readStore(),
      actor = sessionUser(value, tokenFrom(request));
    requireManager(actor);
    return respond({
      ...broadcastSnapshot(value, actor),
      connected: smsConnected(runtime()),
    });
  } catch {
    return respond({ error: '관리자 이상만 조회할 수 있습니다.' }, 403);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const token = tokenFrom(request),
      { value } = await readStore(),
      actor = sessionUser(value, token);
    requireManager(actor);
    const raw = await request.text();
    if (raw.length > 10000)
      return respond({ error: '요청 내용이 너무 큽니다.' }, 413);
    const body = JSON.parse(raw);
    if (!['preview', 'send', 'cancel', 'block'].includes(body.type))
      throw Error('요청을 확인하세요.');
    await rateLimit(
      `broadcast:${actor.id}:${body.type}`,
      body.type === 'send' ? 10 : 30,
    );
    // External reads stay outside CAS retries. No external send happens in a transaction.
    const quote = ['preview', 'send'].includes(body.type)
      ? await readBroadcastQuote(runtime())
      : null;
    const { result } = await changeStore((s) => {
      const currentActor = sessionUser(s, token);
      requireManager(currentActor);
      if (body.type === 'preview')
        return {
          preview: prepareBroadcast(s, currentActor, body.text, quote),
          quote,
        };
      if (body.type === 'send')
        return startBroadcast(
          s,
          currentActor,
          body.previewId,
          quote,
          quote?.available,
        );
      if (body.type === 'cancel') cancelBroadcast(s, currentActor, body.id);
      if (body.type === 'block') setBroadcastBlocked(s, currentActor, body);
      return { ok: true };
    });
    if (body.type === 'send') after(() => flushCustomerBroadcasts());
    return respond(result);
  } catch (error) {
    return respond(
      {
        error:
          error instanceof Error
            ? error.message
            : '문자 요청을 처리하지 못했습니다.',
      },
      400,
    );
  }
}
