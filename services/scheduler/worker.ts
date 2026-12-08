import { DurableObject } from 'cloudflare:workers';
type Env = { CLOCK: DurableObjectNamespace<RotationClock>; APP_ORIGIN: string; SCHEDULER_SECRET: string; OAI_SITES_AUTHORIZATION_TOKEN?: string };
/** A durable server alarm runs even when every iPhone is locked or disconnected. */
export class RotationClock extends DurableObject<Env> {
  async fetch() {
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null) await this.ctx.storage.setAlarm(Date.now() + 1000);
    return Response.json({ active: true, lastSuccess: await this.ctx.storage.get('lastSuccess') || null });
  }
  async alarm() {
    try {
      const url = new URL('/api/tick', this.env.APP_ORIGIN);
      if (url.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(url.hostname)) throw Error('HTTPS required');
      const headers: Record<string, string> = { Authorization: `Bearer ${this.env.SCHEDULER_SECRET}` };
      if (this.env.OAI_SITES_AUTHORIZATION_TOKEN) headers['OAI-Sites-Authorization'] = `Bearer ${this.env.OAI_SITES_AUTHORIZATION_TOKEN}`;
      // Workers supports manual redirects; reject 3xx below so credentials never follow them.
      const response = await fetch(url, { method: 'POST', headers, redirect: 'manual', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw Error(`Tick HTTP ${response.status}`);
      const result = await response.json() as { ok?: boolean };
      if (result.ok !== true) throw Error('Tick was not acknowledged');
      await this.ctx.storage.put('lastSuccess', Date.now());
    } catch (error) { console.error('Rotation clock retry:', error instanceof Error ? error.message : 'unknown'); }
    finally { await this.ctx.storage.setAlarm(Date.now() + 5000); }
  }
}
export default {
  async fetch(request: Request, env: Env) {
    if (!env.SCHEDULER_SECRET || request.headers.get('authorization') !== `Bearer ${env.SCHEDULER_SECRET}`) return new Response('Unauthorized', { status: 401 });
    return env.CLOCK.get(env.CLOCK.idFromName('jinsimwoo')).fetch('https://clock.internal/ensure');
  },
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(env.CLOCK.get(env.CLOCK.idFromName('jinsimwoo')).fetch('https://clock.internal/ensure'));
  },
};
