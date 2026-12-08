import { appGateway } from '../operations/worker.mjs';

// Same account store, cookies scoped to the current host, and the existing
// gateway's same-origin checks. No CORS wildcard or credential in a URL.
export async function officeGateway(request, fetchUpstream = fetch) {
  const url = new URL(request.url);
  const originalOrigin = url.origin;
  if (url.pathname === '/') url.pathname = '/office';
  const response = await appGateway(new Request(url, request), fetchUpstream);
  const headers = new Headers(response.headers);
  const location = headers.get('location');
  if (location) {
    const target = new URL(location, originalOrigin);
    if (target.origin === originalOrigin && target.pathname === '/office') {
      target.pathname = '/';
      headers.set('location', target.href);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
export default {
  async fetch(request) {
    try {
      return await officeGateway(request);
    } catch {
      return new Response('연결을 확인한 뒤 다시 열어 주세요.', {
        status: 502,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }
  },
};
