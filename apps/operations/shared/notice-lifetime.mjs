// Reservation changes remain useful after briefly leaving the app. Assignment
// instructions still expire promptly so staff are not sent to an old position.
export const noticeExpiresAt = (notice) =>
  notice.at + (notice.kind === 'reservation-manager' ? 86400000 : 120000);
export const noticeIsFresh = (notice, now = Date.now()) =>
  Number.isFinite(notice.at) && now < noticeExpiresAt(notice);
