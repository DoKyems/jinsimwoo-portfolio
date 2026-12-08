import { publicUser } from '../accounts/access.mjs';
import { calendarSnapshot } from '../calendar/work-calendar.mjs';
import { workdayDate } from '../assignments/rotation.mjs';
import { payrollPunches } from '../attendance/payroll-attendance.mjs';

// Payroll access is deliberately narrower than operational isManager(), which
// also grants male_staff access to restaurant reservations and assignments.
export const canAccessOffice = (user) =>
  !!user &&
  !user.disabled &&
  ['manager', 'owner', 'developer'].includes(user.role);

export function officeSnapshot(store, user, now = Date.now()) {
  if (!canAccessOffice(user))
    throw Error('관리자·손CEO·개발자만 접근할 수 있습니다.');
  const calendar = calendarSnapshot(store, user, 'all');
  const punches = payrollPunches(store);
  const people = new Map();
  const days = Object.fromEntries(
    Object.entries(calendar.days).map(([date, day]) => {
      const entries = day.entries.map((entry) => {
        const key = entry.userId
          ? `user:${entry.userId}`
          : `guest:${entry.name.normalize('NFKC').trim()}`;
        const person = {
          key,
          name: entry.name,
          role: entry.role,
          additionalRoles: entry.additionalRoles || [],
          disabled: !!entry.disabled,
        };
        people.set(key, person);
        return {
          ...person,
          plannedStart: entry.plannedStart,
          punch: punches[date]?.[key],
        };
      });
      return [date, { entries, closed: day.closed }];
    }),
  );
  for (const person of store.users) {
    const key = `user:${person.id}`;
    if (
      !people.has(key) &&
      ['employee', 'newcomer', 'manager', 'male_staff'].includes(person.role)
    )
      people.set(key, {
        key,
        name: person.name,
        role: person.role,
        disabled: !!person.disabled,
      });
  }
  for (const [date, recorded] of Object.entries(punches)) {
    const day = days[date] ??= { entries: [], closed: false };
    const scheduled = new Set(day.entries.map((person) => person.key));
    for (const [key, punch] of Object.entries(recorded)) {
      if (scheduled.has(key)) continue;
      const account = key.startsWith('user:') && store.users.find((u) => 'user:' + u.id === key);
      const person = people.get(key) || {
        key, name: account?.name || punch.name || (key.startsWith('guest:') ? key.slice(6) : '미연결 직원'),
        role: account?.role || 'employee', disabled: !!account?.disabled,
      };
      people.set(key, person);
      day.entries.push({ ...person, unscheduled: true, punch });
    }
  }
  return {
    user: publicUser(user),
    days,
    people: [...people.values()],
    now,
    workDate: workdayDate(now),
  };
}
