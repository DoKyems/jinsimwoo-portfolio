import { changeStore, readStore, rateLimit } from '@/lib/store';
import { requirePhoneChangePassword } from '@/lib/security';
import { sessionUser } from '@/lib/service';
import { respond, sameOrigin, tokenFrom } from '@/lib/transport';
import { publicUser, isManager, canViewEmployeePersonalInfo } from '@/domain/accounts/access.mjs';
import { normalizePhone, uniquePhone, accountLog } from '@/domain/accounts/accounts.mjs';
import {
  employmentRecord,
  employmentSubmissionStatus,
  requireEmploymentAccess,
  DOCUMENT_KINDS,
} from '@/domain/accounts/employment.mjs';
import {
  employmentForm,
  prepareEmployment,
  readEmployment,
  removeEmploymentFiles,
  logEmploymentAccess,
  downloadEmploymentFile,
  flushEmploymentCleanup,
} from '@/lib/employment';

export async function GET(request: Request) {
  try {
    const { value } = await readStore(),
      actor = sessionUser(value, tokenFrom(request));
    if (!actor) return respond({ error: '로그인이 필요합니다.' }, 401);
    const params = new URL(request.url).searchParams,
      own = params.get('self') === '1';
    const targetId = params.get('userId') || actor.id,
      document = params.get('document');
    if (own && targetId !== actor.id)
      return respond({ error: '본인 정보만 확인할 수 있습니다.' }, 403);
    const privateAccess = canViewEmployeePersonalInfo(actor);
    if (!own && !isManager(actor))
      return respond({ error: '직원 명단을 조회할 권한이 없습니다.' }, 403);
    if (own || document) requireEmploymentAccess(actor, targetId, !!document);
    if (document) {
      if (!DOCUMENT_KINDS.includes(document)) throw Error('서류를 확인하세요.');
      const profile = await readEmployment(
        value.employmentProfiles?.[targetId],
        targetId,
      );
      if (!profile?.documents?.[document])
        return respond({ error: '등록된 서류가 없습니다.' }, 404);
      await logEmploymentAccess(actor.id, targetId, `${document} 서류 조회`);
      return await downloadEmploymentFile(profile.documents[document]);
    }
    if (privateAccess) await logEmploymentAccess(
      actor.id,
      own ? actor.id : 'directory',
      own ? '본인 정보 조회' : '직원 정보 목록 조회',
    );
    const people = own
      ? [actor]
      : value.users.filter((user) => user.role !== 'tablet' && user.role !== 'owner');
    const employees = await Promise.all(
      people.map(async (user) => {
        const basic = { ...publicUser(user), disabled: !!user.disabled };
        if (!privateAccess && !own) return basic;
        const envelope = value.employmentProfiles?.[user.id];
        const profile = await readEmployment(envelope, user.id);
        const revision = envelope?.revision || '';
        return privateAccess
          ? { ...basic, revision, phone: user.phone || '', canDelete: true, ...employmentRecord(profile) }
          : { ...basic, revision, hasPhone: !!user.phone, ...employmentSubmissionStatus(profile) };
      }),
    );
    return respond({ employees }, 200, {
      'Cache-Control': 'private, no-store',
      Vary: 'Cookie',
    });
  } catch (error) {
    return respond(
      {
        error:
          error instanceof Error
            ? error.message
            : '직원 정보를 불러오지 못했습니다.',
      },
      403,
    );
  }
}
export async function POST(request: Request) {
  let prepared: Awaited<ReturnType<typeof prepareEmployment>> | undefined,
    targetId = '';
  try {
    sameOrigin(request);
    const token = tokenFrom(request),
      { value } = await readStore(),
      actor = sessionUser(value, token);
    if (!actor) return respond({ error: '로그인이 필요합니다.' }, 401);
    await rateLimit(`${actor.id}:employment`, 60);
    if (request.headers.get('content-type')?.includes('application/json')) {
      const raw = await request.text();
      if (raw.length > 2000) throw Error('요청 내용이 너무 큽니다.');
      const body = JSON.parse(raw);
      requireEmploymentAccess(actor, body.userId, true);
      if (!['reveal', 'delete'].includes(body.type))
        throw Error('지원하지 않는 요청입니다.');
      const profile = await readEmployment(
        value.employmentProfiles?.[body.userId],
        body.userId,
      );
      if (!profile) throw Error('아직 등록한 정보가 없습니다.');
      if (body.type === 'delete') {
        await changeStore((store) => {
          if (!canViewEmployeePersonalInfo(sessionUser(store, token)))
            throw Error('권한이 변경됐습니다.');
          if (
            store.employmentProfiles?.[body.userId]?.revision !== body.revision
          )
            throw Error('정보가 변경됐습니다. 새로고침하세요.');
          store.employmentCleanup = [
            ...new Set([
              ...(store.employmentCleanup || []),
              ...Object.values(profile.documents).map((doc: any) => doc.key),
            ]),
          ];
          delete store.employmentProfiles![body.userId];
        }, { actorId: actor.id, userId: body.userId, action: '직원 정보·서류 삭제' });
        await flushEmploymentCleanup().catch(() => {});
        return respond({ ok: true });
      }
      await logEmploymentAccess(actor.id, body.userId, '주민등록번호 확인');
      return respond({ residentNumber: profile.residentNumber }, 200, {
        'Cache-Control': 'private, no-store',
      });
    }
    targetId = actor.id;
    requireEmploymentAccess(actor, targetId);
    const form = await employmentForm(request),
      previous = value.employmentProfiles?.[targetId];
    if (String(form.get('revision') || '') !== (previous?.revision || ''))
      throw Error('다른 기기에서 변경했습니다. 정보를 다시 열어 주세요.');
    const phone = normalizePhone(form.get('phone') || actor.phone);
    const password = form.get('currentPassword');
    requirePhoneChangePassword(actor, phone, password);
    uniquePhone(value, phone, targetId);
    prepared = await prepareEmployment(form, targetId, previous);
    await changeStore((store) => {
      const currentActor = sessionUser(store, token);
      requireEmploymentAccess(currentActor, targetId);
      if (currentActor?.id !== targetId)
        throw Error('로그인 상태가 변경됐습니다.');
      if (
        (store.employmentProfiles?.[targetId]?.revision || '') !==
        (previous?.revision || '')
      )
        throw Error('다른 기기에서 변경했습니다. 정보를 다시 열어 주세요.');
      requirePhoneChangePassword(currentActor, phone, password);
      if (!form.get('phone') && currentActor.phone !== actor.phone)
        throw Error('전화번호가 변경되었습니다. 정보를 다시 열어 주세요.');
      uniquePhone(store, phone, targetId);
      currentActor.phone = phone;
      currentActor.updatedAt = Date.now();
      store.employmentProfiles ??= {};
      store.employmentProfiles[targetId] = prepared!.envelope;
      store.employmentCleanup = [
        ...new Set([...(store.employmentCleanup || []), ...prepared!.replaced]),
      ];
      accountLog(store, currentActor, currentActor, '직원 정보·서류 등록');
    }, { actorId: actor.id, userId: targetId, action: '직원 정보·서류 수정 및 동의' });
    await flushEmploymentCleanup().catch(() => {});
    return respond({ ok: true });
  } catch (error) {
    if (prepared && targetId) {
      try {
        const { value } = await readStore();
        if (
          value.employmentProfiles?.[targetId]?.revision !==
          prepared.envelope.revision
        )
          await removeEmploymentFiles(prepared.uploaded);
      } catch {}
    }
    return respond(
      {
        error:
          error instanceof Error
            ? error.message
            : '직원 정보를 저장하지 못했습니다.',
      },
      400,
    );
  }
}
