import { changeStore, readStore, rateLimit } from '@/lib/store';
import { action } from '@/lib/service';
import { verifyPassword, cleanName, cleanPassword } from '@/lib/security';
import { respond, sameOrigin } from '@/lib/transport';
import { sessionCookie } from '@/domain/accounts/sessions.mjs';
import { normalizePhone, uniquePhone } from '@/domain/accounts/accounts.mjs';
import {
  employmentForm,
  prepareEmployment,
  removeEmploymentFiles,
} from '@/lib/employment';

export async function POST(request: Request) {
  let prepared: Awaited<ReturnType<typeof prepareEmployment>> | undefined;
  const userId = crypto.randomUUID();
  try {
    sameOrigin(request);
    await rateLimit(
      `${request.headers.get('cf-connecting-ip') || 'local'}:enroll`,
      10,
    );
    const form = await employmentForm(request);
    const body = {
      type: 'join',
      name: cleanName(form.get('name')),
      password: cleanPassword(form.get('password')),
      phone: normalizePhone(form.get('phone')),
      inviteCode: String(form.get('inviteCode') || '').slice(0, 128),
      autoLogin: form.get('autoLogin') !== 'false',
    };
    const { value } = await readStore();
    if (!value.users.length || value.users.length >= 100)
      throw Error('현재 직원 가입이 불가능합니다. 관리자에게 문의하세요.');
    if (!verifyPassword(body.inviteCode, value.inviteHash))
      throw Error('직원 초대 코드가 일치하지 않아요.');
    uniquePhone(value, body.phone, undefined);
    if (value.users.some((user) => user.name === body.name))
      throw Error('같은 이름의 계정이 있습니다. 가입했다면 로그인하세요.');
    prepared = await prepareEmployment(form, userId);
    const { result } = await changeStore((store) =>
      action(store, null, body, { userId, envelope: prepared!.envelope }),
      { actorId: userId, userId, action: '가입 정보 제출' },
    );
    const response = result as any;
    const headers = {
      'Set-Cookie': sessionCookie(
        response.issued,
        response.session?.autoLogin === true,
        new URL(request.url).protocol === 'https:',
      ),
    };
    delete response.issued;
    return respond(response, 200, headers);
  } catch (error) {
    // A lost response after a committed write must not delete the user's files.
    if (prepared) {
      try {
        const { value } = await readStore();
        if (!value.employmentProfiles?.[userId])
          await removeEmploymentFiles(prepared.uploaded);
      } catch {}
    }
    return respond(
      {
        error:
          error instanceof Error
            ? error.message
            : '가입을 완료하지 못했습니다.',
      },
      400,
    );
  }
}
