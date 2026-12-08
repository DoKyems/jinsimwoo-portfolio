import { requireManager } from '../accounts/access.mjs';
import { formatPhone } from '../accounts/accounts.mjs';
import {
  fullReservationDate,
  reservationDetailsUrl,
  shopDetails,
  ensureReservationLinks,
  newReservationToken,
} from '../reservations/reservation-details.mjs';

export const reminderDays = [7, 1, 0];
export const reminderLabel = (days) =>
  days === 'updated'
    ? '예약 변경'
    : days === 'manual'
      ? '수동 발송'
      : days === 'created'
        ? '예약 등록 직후'
        : days === 0
          ? '당일'
          : days === 1
            ? '전날'
            : `${days}일 전`;
export const defaultMessageTemplate = [
  '예약해 주셔서 감사드립니다.',
  '진심우에서 예약 내용을 안내드립니다',
  '',
  '[날짜] {예약일전체}',
  '[시간] {예약시간}',
  '[인원] {인원}명',
  '[전화번호] {예약전화}',
  '',
  '매장 안내, 매장 위치, 주차장 위치 등 상세 내용을 보시려면 아래 링크를 눌러 주세요.',
  '',
  '감사합니다.',
  '',
  '{상세링크}',
].join('\n');
export const defaultMessageConfig = () => ({
  revision: 0,
  enabled: false,
  times: { 7: '12:00', 1: '14:00', 0: '15:00' },
  template: defaultMessageTemplate,
  enabledAt: 0,
});
const messageState = (store) =>
  (store.customerMessages ??= { config: defaultMessageConfig(), jobs: [] });
// Requested shop schedule. Apply once so later manager edits remain authoritative.
export function configureRequestedReminders(
  store,
  connected,
  now = Date.now(),
) {
  if (!connected) return false;
  const updateTimes = !store.migrations?.reservationSmsFourStages20260928;
  const updateTemplate = !store.migrations?.reservationSmsCustomerPhone20260929;
  if (!updateTimes && !updateTemplate) return false;
  const state = messageState(store);
  state.config = {
    ...state.config,
    ...(updateTimes
      ? {
          times: { 7: '12:00', 1: '14:00', 0: '15:00' },
          enabled: true,
          enabledAt: state.config.enabled ? state.config.enabledAt : now,
        }
      : {}),
    ...(updateTemplate ? { template: defaultMessageTemplate } : {}),
    revision: state.config.revision + 1,
    updatedAt: now,
    updatedBy: 'shop-reminder-update-20260929',
  };
  store.migrations ??= {};
  store.migrations.reservationSmsFourStages20260928 = true;
  store.migrations.reservationSmsFriendlyCopy20260928 = true;
  store.migrations.reservationSmsStageCopy20260929 = true;
  store.migrations.reservationSmsFinalLinkCopy20260929 = true;
  store.migrations.reservationSmsCustomerPhone20260929 = true;
  return true;
}
export function mobileNumber(value) {
  const phone = String(value || '')
    .replace(/[\s()-]/g, '')
    .replace(/^\+82/, '0');
  return /^(?:010\d{8}|01[16789]\d{7,8})$/.test(phone) ? phone : null;
}
/**
 * @param {string} template
 * @param {{date: string, time: string, guests: number, name: string, phone?: string, detailsToken?: string}} reservation
 * @param {number | 'created' | 'updated' | 'manual'} [days]
 */
export function renderReminder(template, reservation, days = 'created') {
  const values = {
    예약일: reservation.date.slice(5).replace('-', '/'),
    예약일전체: fullReservationDate(reservation.date),
    예약시간: reservation.time,
    인원: String(reservation.guests),
    이름: reservation.name,
    예약전화: reservation.phone
      ? formatPhone(mobileNumber(reservation.phone) || reservation.phone)
      : '미등록',
    매장전화: shopDetails.phoneLabel,
    상세링크: reservationDetailsUrl(reservation),
    안내:
      days === 'updated'
        ? '예약 내용이 변경되었습니다.'
        : days === 'manual'
          ? '예약 내용을 안내드립니다.'
          : days === 'created'
            ? '예약 완료되었습니다.'
            : days === 0
              ? '오늘 예약일입니다.'
              : days === 1
                ? '예약일 하루 전입니다.'
                : `예약일 ${days}일 전입니다.`,
  };
  const message = template.replace(
    /\{([^{}]+)\}/g,
    (all, key) => values[key] ?? all,
  );
  return days === 'updated' ? '[진심우 예약 변경]\n' + message : message;
}

// Only customer-visible booking details trigger another SMS. Table and memo
// edits neither send a message nor invalidate one already queued.
export const reservationMessageFingerprint = (r) =>
  JSON.stringify([
    r.date,
    r.time,
    r.guests,
    r.name,
    mobileNumber(r.phone) || r.phone,
  ]);

function queueEvent(store, reservation, kind, id, now) {
  const state = messageState(store);
  const existing = state.jobs.find((job) => job.id === id);
  if (existing) return existing;
  const job = {
    id,
    reservationId: reservation.id,
    source: 'reservation-event',
    days: kind,
    date: reservation.date,
    time: reservation.time,
    name: reservation.name,
    phone: mobileNumber(reservation.phone),
    text: renderReminder(state.config.template, reservation, kind),
    fingerprint: reservationMessageFingerprint(reservation),
    reservationAt: Date.parse(
      `${reservation.date}T${reservation.time}:00+09:00`,
    ),
    status: 'pending',
    dueAt: now,
    queuedAt: now,
  };
  state.jobs.push(job);
  return job;
}

export function queueReservationUpdate(store, before, after, now = Date.now()) {
  if (
    !before ||
    reservationMessageFingerprint(before) ===
      reservationMessageFingerprint(after)
  )
    return null;
  // Unsent stale content must not reach a previous phone number after an edit.
  for (const job of store.customerMessages?.jobs || []) {
    if (
      job.reservationId === after.id &&
      job.source === 'reservation-event' &&
      job.status === 'pending'
    ) {
      job.status = 'cancelled';
      job.reason = '예약 내용 변경으로 취소';
    }
  }
  if (
    !after.smsEnabled ||
    !mobileNumber(after.phone) ||
    !store.customerMessages?.config.enabled ||
    Date.parse(`${after.date}T${after.time}:00+09:00`) <= now
  )
    return null;
  return queueEvent(
    store,
    after,
    'updated',
    `${after.id}:updated:${after.revision}`,
    now,
  );
}

export function queueManualReservationMessage(
  store,
  actor,
  body,
  connected,
  now = Date.now(),
) {
  requireManager(actor);
  if (!connected) throw Error('문자 발송 서비스 연결을 확인하세요.');
  if (
    typeof body.requestId !== 'string' ||
    !/^[a-zA-Z0-9-]{16,80}$/.test(body.requestId)
  )
    throw Error('발송 화면을 다시 열어 주세요.');
  const r = store.reservations?.find((r) => r.id === body.id);
  if (!r || r.revision !== body.revision)
    throw Error('예약이 변경되거나 삭제됐습니다. 다시 선택하세요.');
  if (!mobileNumber(r.phone))
    throw Error('문자를 받을 휴대폰 번호를 입력하세요.');
  const state = messageState(store),
    id = `${r.id}:manual:${body.requestId}`;
  const existing = state.jobs.find((job) => job.id === id);
  if (existing) return existing;
  if (
    state.jobs.some(
      (job) =>
        job.reservationId === r.id &&
        ((job.status === 'sending' && job.startedAt > now - 120000) ||
          (['pending', 'accepted', 'unknown'].includes(job.status) &&
            (job.startedAt || job.queuedAt || job.dueAt) > now - 60000)),
    )
  )
    throw Error(
      '문자를 요청한 지 1분이 지나지 않았습니다. 발송 내역을 확인하세요.',
    );
  ensureReservationLinks(store);
  return queueEvent(store, r, 'manual', id, now);
}

export function reservationMessageStatuses(store, now = Date.now()) {
  const statuses = new Map();
  for (const job of store.customerMessages?.jobs || []) {
    const at = job.startedAt || job.queuedAt || job.dueAt;
    if (
      job.status === 'cancelled' ||
      (statuses.get(job.reservationId)?.at || 0) > at
    )
      continue;
    statuses.set(job.reservationId, {
      status:
        job.status === 'sending' && job.startedAt < now - 120000
          ? 'unknown'
          : job.status,
      at,
      reason: job.reason || null,
    });
  }
  return statuses;
}

export function isCustomerMessageDue(plan, enabled, now, reservationId) {
  return (
    (!reservationId ||
      (plan.reservationId === reservationId &&
        typeof plan.days === 'string')) &&
    (enabled || plan.days === 'manual') &&
    plan.status === 'pending' &&
    plan.dueAt <= now &&
    plan.dueAt >= now - 3600000 &&
    (plan.days === 'manual' || plan.reservationAt > now)
  );
}
export function saveMessageConfig(
  store,
  actor,
  body,
  connected,
  now = Date.now(),
) {
  requireManager(actor);
  const state = messageState(store),
    old = state.config;
  if (body.revision !== old.revision)
    throw Error('다른 기기에서 문자 설정을 변경했습니다. 다시 확인하세요.');
  if (typeof body.enabled !== 'boolean')
    throw Error('자동 발송 설정을 확인하세요.');
  const times = Object.fromEntries(
    reminderDays.map((day) => {
      const time = body.times?.[day];
      if (
        typeof time !== 'string' ||
        (time !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
      )
        throw Error('발송시간을 확인하세요.');
      return [day, time];
    }),
  );
  const template =
    typeof body.template === 'string' ? body.template.trim() : '';
  if (
    !template ||
    template.length > 500 ||
    /\{(?!예약일\}|예약일전체\}|예약시간\}|인원\}|이름\}|안내\}|예약전화\}|매장전화\}|상세링크\})[^}]*\}/.test(
      template,
    ) ||
    (!template.includes('{예약일}') && !template.includes('{예약일전체}')) ||
    !template.includes('{예약시간}')
  )
    throw Error(
      '문구에 {예약일} 또는 {예약일전체}와 {예약시간}을 포함하고 500자 이내로 입력하세요.',
    );
  if (body.enabled && (!connected || reminderDays.some((day) => !times[day])))
    throw Error('발송 업체 연결과 세 번의 발송시간 설정을 완료하세요.');
  state.config = {
    revision: old.revision + 1,
    enabled: body.enabled,
    times,
    template,
    enabledAt: body.enabled && !old.enabled ? now : old.enabledAt,
    updatedAt: now,
    updatedBy: actor.id,
  };
}
export function reminderPlan(store, now = Date.now(), includeText = true) {
  const config = store.customerMessages?.config || defaultMessageConfig();
  const jobs = new Map(
    (store.customerMessages?.jobs || []).map((j) => [j.id, j]),
  );
  const plans = [];
  for (const r of store.reservations || []) {
    if (!r.smsEnabled || !mobileNumber(r.phone)) continue;
    const reservationAt = Date.parse(`${r.date}T${r.time}:00+09:00`);
    const stages = reminderDays.flatMap((days) => {
      const time = config.times[days];
      return time
        ? [
            {
              days,
              dueAt: Date.parse(`${r.date}T${time}:00+09:00`) - days * 86400000,
            },
          ]
        : [];
    });
    // Only new bookings explicitly marked at creation get a registration SMS.
    // Its key is independent of reservation date, so edits cannot send it twice.
    if (r.registrationSmsAt)
      stages.unshift({ days: 'created', dueAt: r.registrationSmsAt });
    for (const { days, dueAt } of stages) {
      const id =
          days === 'created' ? `${r.id}:created` : `${r.id}:${r.date}:${days}`,
        job = jobs.get(id);
      // No catch-up bursts when a booking is added late or messaging is enabled.
      if (
        !job &&
        ((days !== 'created' &&
          r.registrationSmsAt &&
          dueAt <= r.registrationSmsAt) ||
          dueAt <
            Math.max(config.enabledAt || 0, r.smsEnabledAt || r.createdAt) ||
          dueAt >= reservationAt)
      )
        continue;
      if (reservationAt <= now && !job) continue;
      plans.push({
        id,
        reservationId: r.id,
        date: r.date,
        time: r.time,
        name: r.name,
        days,
        dueAt,
        reservationAt,
        phone: mobileNumber(r.phone),
        ...(includeText
          ? { text: renderReminder(config.template, r, days) }
          : {}),
        status: job?.status || 'pending',
      });
    }
  }
  const reservations = new Map(
    (store.reservations || []).map((r) => [r.id, r]),
  );
  for (const job of jobs.values()) {
    if (job.source !== 'reservation-event') continue;
    const r = reservations.get(job.reservationId);
    if (
      !r ||
      !mobileNumber(r.phone) ||
      job.fingerprint !== reservationMessageFingerprint(r) ||
      (job.days !== 'manual' && !r.smsEnabled)
    )
      continue;
    const { text, ...plan } = job;
    plans.push({ ...plan, ...(includeText ? { text } : {}) });
  }
  return plans.sort((a, b) => a.dueAt - b.dueAt);
}
// Revoke an existing link when retained delivery history proves it was addressed to another recipient.
export function migrateRecipientLinks(store) {
  store.migrations ??= {};
  if (store.migrations.recipientLinksV2) return;
  const jobs = store.customerMessages?.jobs || [];
  const reservations = new Map((store.reservations || []).map((r) => [r.id, r]));
  const changed = new Set();
  for (const job of jobs) {
    const r = reservations.get(job.reservationId);
    if (!r || !r.detailsToken || !job.text?.includes('/reservation/' + r.detailsToken)) continue;
    if (['sent', 'unknown', 'sending'].includes(job.status) &&
        ((job.name && job.name !== r.name) || (job.phone && mobileNumber(job.phone) !== mobileNumber(r.phone))))
      changed.add(r);
  }
  const tokens = new Set([...reservations.values()].map((r) => r.detailsToken));
  for (const r of changed) {
    const previous = r.detailsToken;
    r.detailsToken = newReservationToken(tokens);
    tokens.add(r.detailsToken);
    for (const job of jobs)
      if (job.reservationId === r.id && ['pending', 'failed'].includes(job.status) && job.text)
        job.text = job.text.replace('/reservation/' + previous, '/reservation/' + r.detailsToken);
  }
  store.migrations.recipientLinksV2 = true;
}
function withinRetention(job, now) {
  const reservationDay = Date.parse(job.date + 'T23:59:59+09:00');
  return (Number.isFinite(reservationDay) ? reservationDay : (job.queuedAt || 0)) > now - 90 * 86400000;
}
export function pruneCustomerReminders(store, now = Date.now()) {
  const state = store.customerMessages;
  if (state?.jobs?.some((job) => !withinRetention(job, now)))
    state.jobs = state.jobs.filter((job) => withinRetention(job, now));
}
export function claimCustomerReminder(store, now = Date.now(), registrationId) {
  ensureReservationLinks(store);
  const state = messageState(store);
  // A lost response is not evidence of non-delivery. Never resend automatically.
  for (const job of state.jobs)
    if (job.status === 'sending' && job.startedAt < now - 120000) {
      job.status = 'unknown';
      job.reason = '발송 결과 확인 필요';
    }
  pruneCustomerReminders(store, now);
  const plan = reminderPlan(store, now).find((p) =>
    isCustomerMessageDue(p, state.config.enabled, now, registrationId),
  );
  if (!plan) return null;
  const job = {
    ...plan,
    status: 'sending',
    attemptId: crypto.randomUUID(),
    startedAt: now,
  };
  const index = state.jobs.findIndex((j) => j.id === job.id);
  if (index < 0) state.jobs.push(job);
  else state.jobs[index] = job;
  return structuredClone(job);
}
export function completeCustomerReminder(
  store,
  claim,
  result,
  now = Date.now(),
) {
  const job = store.customerMessages?.jobs.find(
    (j) => j.id === claim.id && j.attemptId === claim.attemptId,
  );
  if (!job || !['sending', 'unknown'].includes(job.status)) return;
  Object.assign(job, result, { finishedAt: now });
}
export function retryCustomerReminder(store, actor, body, now = Date.now()) {
  requireManager(actor);
  const job = store.customerMessages?.jobs.find((j) => j.id === body.id);
  if (!job || job.status !== 'failed' || job.attemptId !== body.attemptId)
    throw Error('확인된 발송 실패 건만 재시도할 수 있습니다.');
  const current = reminderPlan(store, now).find((p) => p.id === job.id);
  if (
    (!store.customerMessages.config.enabled && job.days !== 'manual') ||
    !current ||
    (current.days !== 'manual' && current.reservationAt <= now) ||
    current.dueAt < now - 3600000
  )
    throw Error('취소·마감되었거나 발송시간이 1시간 이상 지났습니다.');
  job.status = 'pending';
}
export function customerMessageSnapshot(store, connected, now = Date.now()) {
  const config = store.customerMessages?.config || defaultMessageConfig();
  return {
    config,
    connected,
    upcoming: reminderPlan(store, now, false)
      .filter(
        (p) =>
          p.status === 'pending' &&
          p.dueAt >= now - 3600000 &&
          (p.days === 'manual' || p.reservationAt > now),
      )
      .slice(0, 20)
      .map(({ phone, text, reservationAt, fingerprint, ...p }) => p),
    history: (store.customerMessages?.jobs || [])
      .filter((job) => withinRetention(job, now))
      .sort((a, b) => (b.startedAt || b.queuedAt) - (a.startedAt || a.queuedAt))
      .slice(0, 50)
      .map(({ phone, text, fingerprint, ...j }) => ({
        ...j,
        ...(j.status === 'sending' && j.startedAt < now - 120000
          ? { status: 'unknown', reason: '발송 결과 확인 필요' }
          : {}),
        phone: phone.replace(/^(\d{3})\d+(\d{4})$/, '$1-****-$2'),
      })),
  };
}
