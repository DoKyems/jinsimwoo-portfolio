import { workdayDate } from '../assignments/rotation.mjs';
import { rosterUser } from '../attendance/workforce.mjs';
import { isMaleStaff } from '../accounts/access.mjs';

// Support staff do not have attendance rows: their business-day schedule is
// the source of truth, including developer + male_staff dual roles.
export function receivesDailyOperationsNotice(s, user, now = Date.now()) {
  if (!user || user.disabled) return false;
  if (user.role === 'manager' || user.role === 'owner') return true;
  if (!isMaleStaff(user)) return false;
  const date = workdayDate(now);
  if (s.workCalendar?.closedDates?.[date]) return false;
  return (s.workCalendar?.days?.[date]?.entries || []).some(
    (entry) => rosterUser(s.users, entry)?.id === user.id,
  );
}
