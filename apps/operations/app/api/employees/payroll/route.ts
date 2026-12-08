import { readScreenStore, changeStore, rateLimit } from '@/lib/store';
import { sessionUser } from '@/lib/service';
import { respond, sameOrigin, tokenFrom } from '@/lib/transport';
import {
  employmentForm,
  employmentStorage,
  payrollEnvelope,
  readEmployment,
} from '@/lib/employment';
import {
  missingPayroll,
  completePayroll,
  requireEmploymentAccess,
} from '@/domain/accounts/employment.mjs';
import { sealProfile } from '@/domain/accounts/employment-crypto.mjs';

export async function GET(request: Request) {
  try {
    const { value } = await readScreenStore();
    const actor = sessionUser(value, tokenFrom(request));
    if (!actor) return respond({ error: '로그인이 필요합니다.' }, 401);
    if (actor.role === 'tablet')
      return respond({ error: '직원 정보에 접근할 권한이 없습니다.' }, 403);
    const envelope = await payrollEnvelope(actor.id);
    const profile = await readEmployment(envelope, actor.id);
    return respond({
      userId: actor.id,
      revision: envelope?.revision || '',
      missing: missingPayroll(profile),
    });
  } catch {
    return respond({ error: '급여 정보 등록 상태를 확인할 수 없습니다.' }, 503);
  }
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const token = tokenFrom(request),
      { value } = await readScreenStore();
    const actor = sessionUser(value, token);
    if (!actor) return respond({ error: '로그인이 필요합니다.' }, 401);
    requireEmploymentAccess(actor, actor.id);
    await rateLimit(actor.id + ':payroll-profile', 30);
    const form = await employmentForm(
      request,
      8192,
      '입력한 급여 정보가 너무 깁니다.',
    );
    if (form.get('userId') !== actor.id)
      return respond({ error: '로그인 계정을 다시 확인하세요.' }, 403);
    const previous = await payrollEnvelope(actor.id);
    if (form.get('revision') !== (previous?.revision || ''))
      return respond(
        { error: '다른 기기에서 변경했습니다. 등록 상태를 다시 확인하세요.' },
        409,
      );
    const profile = completePayroll(await readEmployment(previous, actor.id), {
      residentNumber: form.get('residentNumber'),
      bank: form.get('bank'),
      accountNumber: form.get('accountNumber'),
      personalConsent: form.get('personalConsent') === 'on',
      consentVersion: form.get('consentVersion'),
    });
    const envelope = await sealProfile(
      profile,
      employmentStorage().secret,
      actor.id,
    );
    await changeStore(
      (store) => {
        const current = sessionUser(store, token);
        if (current?.id !== actor.id)
          throw Error('로그인 계정을 다시 확인하세요.');
        requireEmploymentAccess(current, actor.id);
        if (
          (store.employmentProfiles?.[actor.id]?.revision || '') !==
          (previous?.revision || '')
        )
          throw Error(
            '다른 기기에서 변경했습니다. 등록 상태를 다시 확인하세요.',
          );
        store.employmentProfiles ??= {};
        store.employmentProfiles[actor.id] = envelope;
      },
      {
        actorId: actor.id,
        userId: actor.id,
        action: '본인 급여 정보 등록 및 동의',
      },
    );
    return respond({ ok: true });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : '급여 정보를 저장하지 못했습니다.';
    return respond(
      { error: message },
      message.startsWith('다른 기기') ? 409 : 400,
    );
  }
}
