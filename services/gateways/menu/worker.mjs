export const UPSTREAM = 'https://menu.example.invalid';

// Keep the menu's existing data while serving it through its own public address.
export async function menuGateway(request, fetchUpstream = fetch) {
  const incoming = new URL(request.url);
  const target = new URL(UPSTREAM);
  target.pathname = incoming.pathname;
  target.search = incoming.search;
  const headers = new Headers(request.headers);
  const changesState = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  if (changesState && headers.get('origin') !== incoming.origin) {
    return Response.json(
      { error: '메뉴판 화면에서 다시 시도해 주세요.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  if (headers.has('origin')) headers.set('origin', UPSTREAM);
  for (const name of [
    'host',
    'forwarded',
    'x-forwarded-host',
    'x-forwarded-proto',
    'x-forwarded-port',
    'oai-sites-authorization',
  ]) headers.delete(name);
  const upstream = await fetchUpstream(target.href, {
    method: request.method,
    headers,
    body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
    redirect: 'manual',
  });
  const outgoing = new Headers(upstream.headers);
  const location = outgoing.get('location');
  if (location) {
    const redirect = new URL(location, UPSTREAM);
    if (redirect.origin === UPSTREAM) {
      outgoing.set('location', incoming.origin + redirect.pathname + redirect.search + redirect.hash);
    }
  }
  if (changesState || incoming.pathname === '/api/menu' || incoming.pathname === '/sw.js') {
    outgoing.set('cache-control', 'no-store');
  }
  outgoing.set('x-content-type-options', 'nosniff');
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: outgoing,
  });
}

export default {
  async fetch(request) {
    try {
      return await menuGateway(request);
    } catch {
      return new Response('연결을 확인한 뒤 메뉴판을 다시 열어 주세요.', {
        status: 502,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }
  },
};
