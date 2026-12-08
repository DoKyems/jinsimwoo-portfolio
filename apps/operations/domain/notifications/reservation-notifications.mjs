import { addNotice } from './notifications.mjs';
import { receivesReservationNotice } from './reservation-audience.mjs';
import { reservationTables } from '../reservations/reservation-tables.mjs';

// Normalize old delivery references before any snapshot or delivery reads them.
export function migrateReservationNoticeIds(store) {
  const legacy = /^(reservation:[a-zA-Z0-9-]+:)[0-9a-f]{48}:/;
  for (const notice of store.notices || [])
    if (legacy.test(notice.id))
      notice.id = notice.id.replace(legacy, '$1legacy:');
  for (const job of store.outbox || []) {
    for (const key of ['id', 'noticeId', 'eventId'])
      if (legacy.test(job[key]))
        job[key] = job[key].replace(legacy, '$1legacy:');
  }
}

const fields = [
  'date',
  'time',
  'tableIds',
  'guests',
  'name',
  'phone',
  'memo',
  'smsEnabled',
];
const dateLabel = (date) => date.slice(5).replace('-', '/');
const summary = (r) =>
  `${dateLabel(r.date)} ${r.time} · ${reservationTables(r).join('·')}번 · ${r.name}님 · ${r.guests}명`;

// Persist with the reservation transaction; external delivery happens after commit.
export function notifyReservationChange(s, before, after, now = Date.now()) {
  const reservation = after || before;
  if (!reservation) return false;
  const changed =
    before && after
      ? fields.filter((key) =>
          key === 'tableIds'
            ? reservationTables(before).join(',') !==
              reservationTables(after).join(',')
            : before[key] !== after[key],
        )
      : [];
  if (before && after && !changed.length) return false;
  const recipients = (s.users || [])
    .filter((u) => receivesReservationNotice(s, u, now))
    .map((u) => u.id);
  if (!recipients.length) return false;
  const kind = !before ? '등록' : !after ? '취소' : '변경';
  const changes = changed.map((key) => {
    if (key === 'date')
      return `날짜 ${dateLabel(before.date)} → ${dateLabel(after.date)}`;
    if (key === 'time') return `시간 ${before.time} → ${after.time}`;
    if (key === 'tableIds')
      return `테이블 ${reservationTables(before).join('·')}번 → ${reservationTables(after).join('·')}번`;
    if (key === 'guests') return `인원 ${before.guests}명 → ${after.guests}명`;
    if (key === 'name') return `예약자 ${before.name}님 → ${after.name}님`;
    if (key === 'phone') return '전화번호 변경';
    if (key === 'memo') return '메모 변경';
    return `고객 안내 문자 ${after.smsEnabled ? '켜짐' : '꺼짐'}`;
  });
  return addNotice(
    s,
    {
      id: `reservation:${reservation.id}:${reservation.createdAt}:${reservation.revision}:${kind}`,
      kind: 'reservation-manager',
      reservationId: reservation.id,
      at: now,
      userIds: recipients,
      title: `진심우 · 예약 ${kind}`,
      body: [summary(reservation), ...changes].join('\n'),
    },
    now,
  );
}
