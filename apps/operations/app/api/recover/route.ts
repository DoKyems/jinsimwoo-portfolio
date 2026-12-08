import { changeStore, rateLimit, runtime } from '@/lib/store';
import { cleanPassword, passwordHash } from '@/lib/security';
import { respond, sameOrigin } from '@/lib/transport';
import { recoveryOwner, resetOwnerPassword } from '@/domain/accounts/recovery.mjs';

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const raw = await request.text();
    if (raw.length > 4000)
      return respond({ error: '요청 내용이 너무 큽니다.' }, 413);
    const body = JSON.parse(raw);
    await rateLimit(
      `${request.headers.get('cf-connecting-ip') || 'local'}:owner-recovery`,
      8,
    );
    const configuration = runtime().OWNER_RECOVERY;
    const result = await changeStore((s) => {
      recoveryOwner(s, configuration, body.token);
      const password = cleanPassword(body.password);
      if (password !== body.confirmation)
        throw Error('입력한 비밀번호가 서로 다릅니다.');
      return resetOwnerPassword(
        s,
        configuration,
        body.token,
        passwordHash(password),
      );
    });
    return respond(result.result, 200, {
      'Set-Cookie':
        'jw_session=; HttpOnly; SameSite=Lax; Secure; Path=/; Max-Age=0',
    });
  } catch (error) {
    return respond(
      {
        error:
          error instanceof Error
            ? error.message
            : '비밀번호를 변경하지 못했습니다.',
      },
      400,
    );
  }
}
