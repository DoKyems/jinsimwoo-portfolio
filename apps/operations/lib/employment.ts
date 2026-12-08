import { runtime, changeStore, readStore } from './store';
import {
  DOCUMENT_KINDS,
  DOCUMENT_LABELS,
  MAX_DOCUMENT_BYTES,
  documentType,
  validateEmployment,
} from '@/domain/accounts/employment.mjs';
import {
  openProfile,
  sealProfile,
  sealBytes,
  openBytes,
} from '@/domain/accounts/employment-crypto.mjs';
export async function logEmploymentAccess(
  actorId: string,
  userId: string,
  action: string,
) {
  const db = runtime().DB as D1Database;
  await db
    .prepare(
      'INSERT INTO employee_access_events (id, actor_id, user_id, action, at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind(crypto.randomUUID(), actorId, userId, action, Date.now())
    .run();
}

export function employmentStorage() {
  const env = runtime();
  if (!env.EMPLOYEE_DATA_KEY || !env.EMPLOYEE_FILES)
    throw Error('직원 정보 저장소 설정이 필요합니다.');
  return {
    secret: env.EMPLOYEE_DATA_KEY as string,
    bucket: env.EMPLOYEE_FILES as R2Bucket,
  };
}
export async function employmentForm(
  request: Request,
  maximum = MAX_DOCUMENT_BYTES * 2 + 100000,
  sizeError = '서류는 각각 10MB 이하로 첨부하세요.',
) {
  if (Number(request.headers.get('content-length') || 0) > maximum) throw Error(sizeError);
  let size = 0;
  const limited = request.body?.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > maximum) throw Error(sizeError);
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(limited, {
    headers: { 'Content-Type': request.headers.get('content-type') || '' },
  }).formData();
}
export async function payrollEnvelope(userId: string) {
  const db = runtime().DB as D1Database;
  const row = await db.prepare(
    "SELECT profile.value AS envelope FROM store, json_each(store.payload, '$.employmentProfiles') AS profile WHERE store.id = ? AND profile.key = ?",
  ).bind('main', userId).first<{envelope:string}>();
  return row ? JSON.parse(row.envelope) : null;
}
export async function readEmployment(envelope: any, userId: string) {
  if (!envelope) return null;
  try {
    return await openProfile(envelope, employmentStorage().secret, userId);
  } catch {
    throw Error('직원 정보를 불러오지 못했습니다. 관리자에게 문의하세요.');
  }
}
export async function prepareEmployment(
  form: FormData,
  userId: string,
  envelope: any = null,
) {
  const { secret, bucket } = employmentStorage();
  const previous = await readEmployment(envelope, userId);
  const profile = validateEmployment(
    {
      address: form.get('address'),
      bank: form.get('bank'),
      accountNumber: form.get('accountNumber'),
      residentNumber: form.get('residentNumber'),
      personalConsent: form.get('personalConsent') === 'on',
      healthConsent: form.get('healthConsent') === 'on',
      consentVersion: form.get('consentVersion'),
    },
    previous,
  );
  const uploaded: string[] = [],
    replaced: string[] = [];
  try {
    for (const kind of DOCUMENT_KINDS) {
      const file = form.get(kind);
      if (!(file instanceof File) || !file.size) {
        if (!previous?.documents?.[kind])
          throw Error(`${DOCUMENT_LABELS[kind]} 파일을 첨부하세요.`);
        continue;
      }
      if (file.size > MAX_DOCUMENT_BYTES)
        throw Error(`${DOCUMENT_LABELS[kind]}은 10MB 이하로 첨부하세요.`);
      const bytes = new Uint8Array(await file.arrayBuffer()),
        media = documentType(bytes);
      const objectKey = `employees/${userId}/${kind}/${crypto.randomUUID()}`;
      const encrypted = await sealBytes(bytes, secret, objectKey);
      await bucket.put(objectKey, encrypted, {
        httpMetadata: { contentType: 'application/octet-stream' },
      });
      uploaded.push(objectKey);
      if (previous?.documents?.[kind]?.key)
        replaced.push(previous.documents[kind].key);
      profile.documents[kind] = {
        key: objectKey,
        type: media.type,
        name: `${DOCUMENT_LABELS[kind]}.${media.extension}`,
        size: file.size,
        at: Date.now(),
      };
    }
    return {
      envelope: await sealProfile(profile, secret, userId),
      uploaded,
      replaced,
    };
  } catch (error) {
    await removeEmploymentFiles(uploaded);
    throw error;
  }
}
export async function removeEmploymentFiles(keys: string[]) {
  if (!keys.length) return;
  await changeStore((store) => {
    store.employmentCleanup = [
      ...new Set([...(store.employmentCleanup || []), ...keys]),
    ];
  });
  await flushEmploymentCleanup().catch(() => {});
}
export async function flushEmploymentCleanup() {
  const { value } = await readStore();
  if (!value.employmentCleanup?.length) return;
  const { bucket } = employmentStorage();
  const removed = await Promise.all(
    value.employmentCleanup.slice(0, 20).map(async (key) => {
      try {
        await bucket.delete(key);
        return key;
      } catch {
        return null;
      }
    }),
  );
  await changeStore((store) => {
    store.employmentCleanup = store.employmentCleanup?.filter(
      (key) => !removed.includes(key),
    );
  });
}
export async function downloadEmploymentFile(document: any) {
  const { secret, bucket } = employmentStorage();
  const stored = await bucket.get(document.key);
  if (!stored) throw Error('서류를 찾을 수 없습니다.');
  const bytes = await openBytes(
    await stored.arrayBuffer(),
    secret,
    document.key,
  );
  return new Response(bytes, {
    headers: {
      'Content-Type': document.type,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(document.name)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
    },
  });
}
