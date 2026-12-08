export const shopDetails = Object.freeze({
  name: '진심우',
  phone: '',
  phoneLabel: '데모 매장',
  hours: '18:00~23:00',
  address: '예시 매장',
  parking: '방문 전 매장에 문의해 주세요.',
  mapUrl: '/store-map.html',
});
export function newReservationToken(existingTokens = []) {
  const used =
    existingTokens instanceof Set ? existingTokens : new Set(existingTokens);
  for (let attempt = 0; attempt < 16; attempt++) {
    const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('');
    if (!used.has(token)) return token;
  }
  throw Error('예약 안내 링크를 생성하지 못했습니다. 다시 시도하세요.');
}
export const reservationDetailsPath = (reservation) =>
  /^[a-f0-9]{48}$/.test(reservation?.detailsToken || '')
    ? `/reservation/${reservation.detailsToken}`
    : null;
export const reservationDetailsUrl = (reservation) => {
  const path = reservationDetailsPath(reservation);
  return path ? `http://localhost:3000${path}` : '';
};
export function ensureReservationLinks(store) {
  const reservations = store.reservations || [];
  const used = new Set(reservations.map((r) => r.detailsToken));
  for (const r of reservations) {
    if (reservationDetailsPath(r)) continue;
    r.detailsToken = newReservationToken(used);
    used.add(r.detailsToken);
  }
}
export function customerReservationDetails(store, token, now = Date.now()) {
  if (!/^[a-f0-9]{48}$/.test(token || '')) return null;
  const matches = (store.reservations || []).filter(
    (r) => r.detailsToken === token,
  );
  // An ambiguous legacy link must never expose the wrong customer's booking.
  if (matches.length !== 1) return null;
  const r = matches[0];
  if (!r || Date.parse(`${r.date}T${r.time}:00+09:00`) + 30 * 86400000 < now)
    return null;
  // Customer links expose only reservation information, never staff, table or internal notes.
  return {
    name: r.name,
    date: r.date,
    time: r.time,
    guests: r.guests,
    phone: r.phone || '',
    shop: shopDetails,
  };
}
export const fullReservationDate = (value) => {
  const d = new Date(`${value}T12:00:00+09:00`);
  return `${d.getUTCFullYear()}.${d.getUTCMonth() + 1}.${d.getUTCDate()} (${['일', '월', '화', '수', '목', '금', '토'][d.getUTCDay()]})`;
};
