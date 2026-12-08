export const tokenFrom = (request: Request) => request.headers.get('cookie')?.split(';').map(x => x.trim()).find(x => x.startsWith('jw_session='))?.slice(11) || null;
export const respond = (body: unknown, status = 200, extra: Record<string, string> = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } });
export function sameOrigin(request: Request) { const origin = request.headers.get('origin'); if (!origin || origin !== new URL(request.url).origin) throw new Error('앱 화면에서 다시 시도해 주세요.'); }
