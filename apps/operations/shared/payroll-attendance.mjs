// Payroll needs the business date of the shift even when the punch was after midnight.
function localClock(at) {
  return Number.isFinite(at)
    ? new Date(at + 9 * 3600000).toISOString().slice(11, 16)
    : '';
}

function combinePunches(previous, next, keepPeriods) {
  if (!previous) return next;
  if (!keepPeriods) return { review: true };
  return {
    review: true,
    periods: [...(previous.periods || [previous]), ...(next.periods || [next])],
  };
}

function shiftPunches(shift, keepPeriods = false) {
  const punches = {};
  for (const person of [
    ...(shift.employees || []),
    ...(shift.removedEmployees || []),
    ...(shift.supportAttendance || []),
  ]) {
    const entries = person.attendanceEntries || [];
    if (!entries.length) continue;
    const key = person.userId
      ? 'user:' + person.userId
      : 'guest:' + person.name.normalize('NFKC').trim();
    const last = entries.at(-1);
    // Split shifts cannot be represented by a single pair without paying the break.
    const pair =
      entries.length > 1
        ? { review: true }
        : {
            inTime: localClock(last.inAt),
            outTime:
              last.outSource === 'attendance' ? localClock(last.outAt) : '',
          };
    // A payroll summary cannot express split shifts or a manager closing a shift.
    if (
      keepPeriods &&
      (entries.length > 1 || last.outSource !== 'attendance')
    ) {
      pair.periods = entries.map(({ inAt, outAt, outSource }) => ({
        inAt,
        outAt,
        outSource,
      }));
    }
    punches[key] = combinePunches(punches[key], pair, keepPeriods);
  }
  return punches;
}

function mergeDay(target, next, keepPeriods = false) {
  for (const [key, pair] of Object.entries(next))
    target[key] = combinePunches(target[key], pair, keepPeriods);
}

// Compact punches outlive the operational archive, which keeps only 30 shifts.
export function archiveWorkShift(store, shift) {
  store.archives.unshift(shift);
  for (const old of store.archives.splice(30)) {
    const punches = shiftPunches(old, true);
    if (!Object.keys(punches).length) continue;
    store.payrollAttendance ??= {};
    mergeDay((store.payrollAttendance[old.date] ??= {}), punches, true);
  }
}

export function payrollPunches(store) {
  const days = {};
  for (const [date, people] of Object.entries(store.payrollAttendance || {})) {
    days[date] = Object.fromEntries(
      Object.entries(people).map(([person, { periods, ...pair }]) => [
        person,
        pair,
      ]),
    );
  }
  for (const shift of [store.shift, ...(store.archives || [])]) {
    if (shift) mergeDay((days[shift.date] ??= {}), shiftPunches(shift));
  }
  return days;
}
