import { changeStore, rateLimit } from '@/lib/store';
import { action } from '@/lib/service';
import { sameOrigin, tokenFrom } from '@/lib/transport';
import { sessionCookie } from '@/domain/accounts/sessions.mjs';

// A normal password form and navigation allow the device password manager to
// recognize a successful sign-in. Passwords never enter a redirect URL.
export async function POST(request: Request) {
  // Only a fixed internal destination may be used after sign-in.
  const destination =
    new URL(request.url).searchParams.get('returnTo') === 'office'
      ? '/office'
      : '/';
  try {
    sameOrigin(request);
  } catch {
    return new Response('앱 화면에서 로그인하세요.', { status: 403 });
  }
  const redirect = (location: string, cookie?: string) =>
    new Response(null, {
      status: 303,
      headers: {
        Location: location,
        'Cache-Control': 'no-store',
        ...(cookie ? { 'Set-Cookie': cookie } : {}),
      },
    });
  try {
    const raw = await request.text();
    if (
      raw.length > 40000 ||
      !request.headers
        .get('content-type')
        ?.startsWith('application/x-www-form-urlencoded')
    )
      return redirect(destination + '?login=invalid');
    const form = new URLSearchParams(raw);
    await rateLimit(
      `${request.headers.get('cf-connecting-ip') || 'local'}:login`,
      15,
    );
    const { result } = await changeStore((s) =>
      action(s, tokenFrom(request), {
        type: 'login',
        name: form.get('username'),
        password: form.get('password'),
        autoLogin: form.get('autoLogin') === 'on',
      }),
    );
    const value = result as any;
    return redirect(
      destination,
      sessionCookie(
        value.issued,
        value.session.autoLogin,
        new URL(request.url).protocol === 'https:',
      ),
    );
  } catch (error) {
    return redirect(
      error instanceof Error && error.message.includes('10분 후')
        ? destination + '?login=limited'
        : destination + '?login=invalid',
    );
  }
}
