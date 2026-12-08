import { requireManager, canViewReservations } from '../accounts/access.mjs';
import { tableIds } from '../assignments/rotation.mjs';
import {
  mobileNumber,
  queueReservationUpdate,
  reservationMessageStatuses,
} from '../customers/customer-reminders.mjs';
import {
  reservationTables,
  selectedReservationTables,
} from './reservation-tables.mjs';
import { isManager } from '../accounts/access.mjs';
import { notifyReservationChange } from '../notifications/reservation-notifications.mjs';
import {
  newReservationToken,
  reservationDetailsPath,
} from './reservation-details.mjs';

function ensureNotSending(store, id, now = Date.now()) {
  if (
    store.customerMessages?.jobs.some(
      (j) =>
        j.reservationId === id &&
        j.status === 'sending' &&
        j.startedAt > now - 120000,
    )
  )
    throw Error('예약 안내 문자를 발송 중입니다. 잠시 후 다시 수정하세요.');
}

const text = (value, max, label, required = false) => {
  if (
    typeof value !== 'string' ||
    value.trim().length > max ||
    (required && !value.trim())
  )
    throw Error(`${label}을 확인하세요.`);
  return value.trim();
};
export function saveReservation(store, actor, body, now = Date.now()) {
  requireManager(actor);
  if (typeof body.id !== 'string' || !/^[a-zA-Z0-9-]{8,80}$/.test(body.id))
    throw Error('예약을 다시 선택하세요.');
  const date = text(body.date, 10, '날짜', true),
    time = text(body.time, 5, '시간', true);
  const timestamp = Date.parse(`${date}T${time}:00+09:00`);
  if (
    !/^20\d{2}-\d{2}-\d{2}$/.test(date) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
    !Number.isFinite(timestamp) ||
    new Date(timestamp + 9 * 3600000).toISOString().slice(0, 10) !== date
  )
    throw Error('예약 날짜와 시간을 확인하세요.');
  if (!tableIds.includes(body.tableId))
    throw Error('예약 테이블을 선택하세요.');
  if (!Number.isInteger(body.guests) || body.guests < 1 || body.guests > 100)
    throw Error('예약 인원은 1~100명으로 입력하세요.');
  const name = text(body.name, 40, '예약자명', true),
    memo = text(body.memo || '', 500, '메모');
  const phone = text(body.phone || '', 30, '전화번호').replace(/[\s()-]/g, '');
  if (phone && !/^\+?\d{8,15}$/.test(phone))
    throw Error('전화번호를 확인하세요.');
  store.reservations ??= [];
  const existing = store.reservations.find((r) => r.id === body.id);
  const selectedTables = selectedReservationTables(body, existing);
  const smsEnabled =
    body.smsEnabled === undefined ? !!existing?.smsEnabled : body.smsEnabled;
  if (typeof smsEnabled !== 'boolean')
    throw Error('예약 안내 문자 설정을 확인하세요.');
  if (smsEnabled && !mobileNumber(phone))
    throw Error('예약 안내 문자를 받을 휴대폰 번호를 입력하세요.');
  ensureNotSending(store, body.id, now);
  if (
    existing &&
    body.revision === 0 &&
    existing.revision === 1 &&
    existing.updatedBy.id === actor.id &&
    Object.entries({
      date,
      time,
      tableId: body.tableId,
      guests: body.guests,
      name,
      phone,
      memo,
      smsEnabled,
    }).every(([key, value]) => existing[key] === value) &&
    JSON.stringify(reservationTables(existing)) ===
      JSON.stringify(selectedTables)
  )
    return existing;
  if (existing && existing.revision !== body.revision)
    throw Error('다른 기기에서 예약을 수정했습니다. 다시 선택하세요.');
  if (!existing && body.revision !== 0)
    throw Error('삭제된 예약입니다. 목록을 확인하세요.');
  if (!existing && store.reservations.length >= 5000)
    throw Error('예약 저장 한도에 도달했습니다. 지난 예약을 정리하세요.');
  const before = existing ? { ...existing } : null;
  const sameRecipient = existing && existing.name === name &&
    (mobileNumber(existing.phone) || existing.phone || '') === (mobileNumber(phone) || phone);
  const record = {
    id: body.id,
    detailsToken: sameRecipient && reservationDetailsPath(existing)
      ? existing.detailsToken
      : newReservationToken(
          new Set(store.reservations.map((r) => r.detailsToken)),
        ),
    date,
    time,
    tableId: body.tableId,
    tableIds: selectedTables,
    guests: body.guests,
    name,
    phone,
    memo,
    smsEnabled,
    smsEnabledAt:
      smsEnabled && !existing?.smsEnabled
        ? now
        : existing?.smsEnabledAt || null,
    registrationSmsAt: existing
      ? existing.registrationSmsAt || null
      : smsEnabled && store.customerMessages?.config.enabled
        ? now
        : null,
    revision: (existing?.revision || 0) + 1,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    updatedBy: { id: actor.id, name: actor.name },
  };
  if (existing) Object.assign(existing, record);
  else store.reservations.push(record);
  queueReservationUpdate(store, before, record, now);
  notifyReservationChange(store, before, record, now);
  return record;
}
export function removeReservation(store, actor, body, now = Date.now()) {
  requireManager(actor);
  const existing = (store.reservations || []).find((r) => r.id === body.id);
  ensureNotSending(store, body.id, now);
  if (!existing || existing.revision !== body.revision)
    throw Error('예약이 변경되거나 삭제됐습니다. 다시 선택하세요.');
  store.reservations = store.reservations.filter((r) => r.id !== body.id);
  notifyReservationChange(store, existing, null, now);
}
export const reservationSnapshot = (store, actor) => {
  const statuses = isManager(actor)
    ? reservationMessageStatuses(store)
    : new Map();
  return (canViewReservations(actor) ? store.reservations || [] : []).map(
    ({
      id,
      date,
      time,
      tableId,
      tableIds,
      guests,
      name,
      phone,
      memo,
      revision,
      smsEnabled,
      detailsToken,
    }) => ({
      id,
      date,
      time,
      tableId,
      tableIds: reservationTables({ tableId, tableIds }),
      guests,
      name,
      phone,
      memo,
      revision,
      smsEnabled: !!smsEnabled,
      detailsPath: reservationDetailsPath({ detailsToken }),
      ...(isManager(actor) ? { messageStatus: statuses.get(id) || null } : {}),
    }),
  );
};
