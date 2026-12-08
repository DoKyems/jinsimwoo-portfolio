import { createHash } from 'node:crypto';
import { isManager, requireManager } from '../accounts/access.mjs';
import { mobileNumber } from './customer-reminders.mjs';
import { customerSources } from './customer-directory.mjs';

export const broadcastBytes = (text) =>
  [...text].reduce((n, c) => n + (c.codePointAt(0) > 127 ? 2 : 1), 0);
const hash = (value) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const state = (store) =>
  (store.customerBroadcasts ??= {
    drafts: [],
    history: [],
    active: null,
    blocked: [],
  });
const masked = (phone) => phone.replace(/^(\d{3})\d+(\d{4})$/, '$1-****-$2');
export function broadcastRecipients(store) {
  const blocked = new Set(
    (store.customerBroadcasts?.blocked || []).map((r) => r.phone),
  );
  const seen = new Set(),
    phones = [];
  let invalid = 0,
    duplicates = 0,
    excluded = 0;
  const sources = customerSources(store);
  const records = [...sources.customers, ...sources.reservations];
  for (const record of records) {
    const phone = mobileNumber(record.phone);
    if (!phone) {
      invalid++;
      continue;
    }
    if (seen.has(phone)) {
      duplicates++;
      continue;
    }
    seen.add(phone);
    if (blocked.has(phone)) {
      excluded++;
      continue;
    }
    phones.push(phone);
  }
  phones.sort();
  return {
    phones,
    total: phones.length,
    records: records.length,
    invalid,
    duplicates,
    excluded,
    fingerprint: hash(phones),
  };
}
export function broadcastText(input) {
  if (typeof input !== 'string' || !input.trim())
    throw Error('문자 내용을 입력하세요.');
  const text = input.trim().replace(/\r\n/g, '\n');
  const rendered = text.startsWith('[진심우]') ? text : '[진심우]\n' + text;
  if (
    broadcastBytes(rendered) > 2000 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(rendered)
  )
    throw Error('문자는 2,000바이트 이내로 입력하세요.');
  return rendered;
}
export function prepareBroadcast(
  store,
  actor,
  input,
  pricing,
  now = Date.now(),
) {
  requireManager(actor);
  const s = state(store),
    text = broadcastText(input),
    recipients = broadcastRecipients(store);
  if (!recipients.total) throw Error('발송 가능한 고객 전화번호가 없습니다.');
  if (recipients.total > 10000)
    throw Error('한 번에 최대 10,000명까지 발송할 수 있습니다.');
  const type = broadcastBytes(text) <= 90 ? 'SMS' : 'LMS',
    unitPrice = pricing?.[type.toLowerCase()];
  if (!Number.isFinite(unitPrice) || unitPrice < 0)
    throw Error('문자 단가를 확인하지 못했습니다. 다시 시도하세요.');
  const { phones, ...counts } = recipients;
  const draft = {
    id: crypto.randomUUID(),
    actorId: actor.id,
    text,
    type,
    unitPrice,
    estimatedCost: Math.ceil(unitPrice * recipients.total * 100) / 100,
    ...counts,
    createdAt: now,
    expiresAt: now + 600000,
  };
  s.drafts = s.drafts
    .filter((d) => d.actorId !== actor.id && d.expiresAt > now)
    .slice(-9);
  s.drafts.push(draft);
  return draft;
}
export function startBroadcast(
  store,
  actor,
  id,
  pricing,
  available,
  now = Date.now(),
) {
  requireManager(actor);
  const s = state(store);
  const existing = [s.active, ...s.history].find((c) => c?.id === id);
  if (existing) {
    if (existing.actorId !== actor.id)
      throw Error('본인이 확인한 문자만 발송할 수 있습니다.');
    return { id: existing.id, alreadyStarted: true };
  }
  const draft = s.drafts.find((d) => d.id === id && d.actorId === actor.id);
  if (!draft || draft.expiresAt <= now)
    throw Error('확인 시간이 지났습니다. 발송 내용을 다시 확인하세요.');
  if (s.active)
    throw Error('진행 중인 전체 발송이 있습니다. 완료 후 다시 시도하세요.');
  const recipients = broadcastRecipients(store);
  if (
    recipients.fingerprint !== draft.fingerprint ||
    pricing?.[draft.type.toLowerCase()] !== draft.unitPrice
  )
    throw Error(
      '고객 명단 또는 단가가 변경됐습니다. 발송 내용을 다시 확인하세요.',
    );
  if (!Number.isFinite(available) || available < draft.estimatedCost)
    throw Error(
      '전체 발송에 필요한 잔액이 부족합니다. 솔라피 충전 후 다시 시도하세요.',
    );
  s.active = {
    ...draft,
    actorName: actor.name,
    startedAt: now,
    status: 'queued',
    pending: recipients.phones,
    batch: null,
    accepted: 0,
    failed: 0,
    unknown: 0,
    cancelled: 0,
    skipped: 0,
    failures: [],
  };
  s.drafts = s.drafts.filter((d) => d.id !== id);
  return { id, alreadyStarted: false };
}
function archive(s, now) {
  const c = s.active;
  if (!c || c.pending.length || c.batch) return;
  const { pending, batch, fingerprint, actorId, expiresAt, ...summary } = c;
  s.history.unshift({
    ...summary,
    actorId,
    status: c.cancelled
      ? 'cancelled'
      : c.unknown || c.failed
        ? 'attention'
        : 'complete',
    finishedAt: now,
  });
  s.history = s.history.slice(0, 30);
  s.active = null;
}
export function cancelBroadcast(store, actor, id, now = Date.now()) {
  requireManager(actor);
  const s = state(store),
    c = s.active;
  if (!c || c.id !== id) return;
  c.cancelled += c.pending.length;
  c.pending = [];
  c.status = c.batch ? 'stopping' : 'cancelled';
  archive(s, now);
}
export function claimBroadcast(store, now = Date.now()) {
  const s = state(store),
    c = s.active;
  if (!c) return null;
  if (c.batch) {
    if (now - c.batch.startedAt <= 120000) return null;
    c.unknown += c.batch.phones.length;
    c.failures.push({
      phone: '이전 발송 묶음',
      reason: '응답 확인 필요 · 자동 재발송 안 함',
    });
    c.batch = null;
  }
  if (!isManager(store.users?.find((u) => u.id === c.actorId))) {
    c.cancelled += c.pending.length;
    c.pending = [];
  }
  const eligible = new Set(broadcastRecipients(store).phones);
  c.pending = c.pending.filter((p) => {
    if (eligible.has(p)) return true;
    c.skipped++;
    return false;
  });
  if (!c.pending.length) {
    archive(s, now);
    return null;
  }
  c.batch = {
    id: crypto.randomUUID(),
    phones: c.pending.splice(0, 500),
    startedAt: now,
  };
  c.status = 'sending';
  return {
    campaignId: c.id,
    batchId: c.batch.id,
    phones: [...c.batch.phones],
    text: c.text,
    type: c.type,
  };
}
export function completeBroadcast(store, claim, results, now = Date.now()) {
  const s = state(store),
    c = s.active;
  if (!c || c.id !== claim.campaignId || c.batch?.id !== claim.batchId) return;
  for (let i = 0; i < c.batch.phones.length; i++) {
    const r = results?.[i],
      status = ['accepted', 'failed', 'unknown'].includes(r?.status)
        ? r.status
        : 'unknown';
    c[status]++;
    if (status !== 'accepted' && c.failures.length < 30)
      c.failures.push({
        phone: masked(c.batch.phones[i]),
        reason: r?.reason || '발송 결과 확인 필요',
      });
  }
  c.batch = null;
  c.status = 'queued';
  archive(s, now);
}
export function setBroadcastBlocked(store, actor, body, now = Date.now()) {
  requireManager(actor);
  const phone = mobileNumber(body.phone);
  if (!phone || typeof body.blocked !== 'boolean')
    throw Error('휴대폰 번호를 확인하세요.');
  const s = state(store);
  s.blocked = s.blocked.filter((r) => r.phone !== phone);
  if (body.blocked) s.blocked.push({ phone, at: now, actorId: actor.id });
}
export function broadcastSnapshot(store, actor) {
  requireManager(actor);
  const s = store.customerBroadcasts;
  const { phones, fingerprint, ...recipients } = broadcastRecipients(store);
  const active = s?.active;
  return {
    recipients,
    blocked: (s?.blocked || []).map(({ phone }) => phone),
    active: active
      ? {
          id: active.id,
          text: active.text,
          type: active.type,
          total: active.total,
          estimatedCost: active.estimatedCost,
          accepted: active.accepted,
          failed: active.failed,
          unknown: active.unknown,
          cancelled: active.cancelled,
          skipped: active.skipped,
          pending: active.pending.length,
          sending: active.batch?.phones.length || 0,
          startedAt: active.startedAt,
          actorName: active.actorName,
          status: active.status,
        }
      : null,
    history: s?.history || [],
  };
}
