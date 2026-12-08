const kst = 9 * 3600000;
const dayMs = 86400000;
const clock = (at) => new Date(at + kst).toISOString().slice(11, 16);
const localDate = (at) => new Date(at + kst).toISOString().slice(0, 10);
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;

function fromClock(day, value) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value || '')) return null;
  const start = Date.parse(day + 'T' + value + ':00+09:00');
  return Number.isFinite(start)
    ? start + (Number(value.slice(0, 2)) < 12 ? dayMs : 0)
    : null;
}

export function attendanceMonth(store, month, now = Date.now()) {
  if (!monthPattern.test(month)) throw Error('조회할 연월을 확인하세요.');
  const accounts = new Map(store.users.map((user) => [user.id, user]));
  const rows = [];
  function append(id, date, person, name, start, end, status) {
    const hasStart = Number.isFinite(start),
      hasEnd = Number.isFinite(end);
    const until = hasEnd ? end : status === 'working' ? now : null;
    rows.push({
      id,
      date,
      person,
      name,
      status,
      inTime: hasStart ? clock(start) : '',
      outTime: hasEnd ? clock(end) : '',
      nextIn: hasStart && localDate(start) > date,
      nextOut: hasEnd && localDate(end) > date,
      minutes:
        hasStart && Number.isFinite(until) && until >= start
          ? Math.floor((until - start) / 60000)
          : null,
      order: hasStart ? start : 0,
    });
  }
  for (const shift of [store.shift, ...(store.archives || [])]) {
    if (!shift?.date.startsWith(month + '-')) continue;
    for (const person of [
      ...shift.employees,
      ...(shift.removedEmployees || []),
      ...(shift.supportAttendance || []),
    ]) {
      const key = person.userId
        ? 'user:' + person.userId
        : 'guest:' + person.name;
      const name = accounts.get(person.userId)?.name || person.name;
      const entries = person.attendanceEntries || [];
      if (!entries.length && ['left', 'present'].includes(person.attendance))
        append(
          shift.id + ':' + person.id,
          shift.date,
          key,
          name,
          null,
          null,
          'review',
        );
      entries.forEach((entry, index) => {
        const status =
          entry.outAt == null
            ? shift === store.shift && person.attendance === 'present'
              ? 'working'
              : 'review'
            : entry.outSource === 'finish-shift'
              ? 'closed'
              : entry.outSource === 'workforce-excluded'
                ? 'excluded'
                : 'done';
        append(
          shift.id + ':' + person.id + ':' + index,
          shift.date,
          key,
          name,
          entry.inAt,
          entry.outAt,
          status,
        );
      });
    }
  }
  for (const [date, people] of Object.entries(store.payrollAttendance || {})) {
    if (!date.startsWith(month + '-')) continue;
    for (const [person, punch] of Object.entries(people)) {
      const name = person.startsWith('user:')
        ? accounts.get(person.slice(5))?.name || '이전 직원'
        : person.slice(6);
      for (const [index, period] of (punch.periods || [punch]).entries()) {
        const start = period.inAt ?? fromClock(date, period.inTime);
        let end = period.outAt ?? fromClock(date, period.outTime);
        if (period.outTime && start !== null && end !== null && end < start)
          end += dayMs;
        const status =
          period.review || start === null || end === null
            ? 'review'
            : period.outSource === 'finish-shift'
              ? 'closed'
              : period.outSource === 'workforce-excluded'
                ? 'excluded'
                : 'done';
        append(
          date + ':' + person + ':' + index,
          date,
          person,
          name,
          start,
          end,
          status,
        );
      }
    }
  }
  rows.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      a.name.localeCompare(b.name, 'ko') ||
      a.order - b.order,
  );
  return rows.map(({ order, ...row }) => row);
}
