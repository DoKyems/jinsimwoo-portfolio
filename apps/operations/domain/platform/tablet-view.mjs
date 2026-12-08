import { isTablet, publicUser } from '../accounts/access.mjs';
import { reservationSnapshot } from '../reservations/reservations.mjs';

// A separate allowlist prevents employee, calendar and account data reaching a
// shared tablet, even when an older client requests the normal state endpoint.
export function tabletView(store, user, now = Date.now()) {
  if (!isTablet(user)) throw Error('태블릿 계정이 아닙니다.');
  return {
    user: publicUser(user),
    reservations: reservationSnapshot(store, user).map(
      ({ smsEnabled, detailsPath, ...reservation }) => reservation,
    ),
    now,
  };
}
