export const normalizeName = (value) =>
  String(value || '')
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .trim();
export function validDate(value) {
  return (
    typeof value === 'string' &&
    /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function timeMinutes(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value).trim());
  if (!match) return null;
  const hour = Number(match[1]),
    minute = Number(match[2]);
  return hour <= 24 && minute < 60 && (hour < 24 || minute === 0)
    ? hour * 60 + minute
    : null;
}
const invalidClock = (value) => Boolean(value) && timeMinutes(value) === null;
export function normalizeTime(value) {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const minutes = timeMinutes(text);
  if (minutes === null)
    throw Error('시간은 18:03처럼 입력해 주세요. 자정은 00:00입니다.');
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
export function workedMinutes(start, end) {
  const a = timeMinutes(start),
    b = timeMinutes(end);
  if (a === null || b === null) return null;
  return b < a ? b + 1440 - a : b - a;
}
export const durationLabel = (minutes) =>
  minutes === null
    ? '—'
    : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
export function calculatePay(minutes, rate) {
  return minutes !== null && Number.isFinite(rate) && rate > 0
    ? Math.round((minutes * rate) / 60)
    : null;
}
export function payrollTotals(rows, rate) {
  if (rows.some((row) => row.overlap)) return { minutes: null, amount: null };
  const minutes = rows.reduce((sum, row) => sum + (row.minutes || 0), 0);
  const payMinutes = rows.reduce(
    (sum, row) =>
      sum +
      (Object.hasOwn(row, 'payMinutes')
        ? row.payMinutes || 0
        : row.minutes || 0),
    0,
  );
  // Match the source form: round once after summing minutes, not daily rounded pay.
  const amount =
    rate > 0
      ? calculatePay(payMinutes, rate)
      : rows.some((row) => row.minutes != null && row.amount == null)
        ? null
        : rows.reduce((sum, row) => sum + (row.amount || 0), 0);
  return { minutes, amount };
}
export function matchPerson(doc, people, overrides = {}) {
  if (Object.hasOwn(overrides, doc.id))
    return people.find((p) => p.key === overrides[doc.id]) || null;
  const matches = people.filter(
    (p) => normalizeName(p.name) === normalizeName(doc.employeeName),
  );
  return matches.length === 1 ? matches[0] : null;
}
export function inspectRow(row, day, person, workDate) {
  const invalidIn = invalidClock(row.inTime) || invalidClock(row.payIn);
  const invalidOut = invalidClock(row.outTime) || invalidClock(row.payOut);
  if (invalidIn || invalidOut)
    return {
      status: 'invalid',
      label: `캡스 ${invalidIn && invalidOut ? '출퇴근' : invalidIn ? '출근' : '퇴근'} 오류 · 확인 필요`,
      missingIn: invalidIn,
      missingOut: invalidOut,
    };
  const planned =
    person && day?.entries.find((p) => p.key === person.key && !p.unscheduled);
  if (row.date > workDate)
    return {
      status: 'future',
      label: '근무 예정',
      plannedStart: planned?.plannedStart,
    };
  if (row.noWork)
    return {
      status: 'reviewed',
      label: '근무 없음 확인',
      plannedStart: planned?.plannedStart,
    };
  const partial = Boolean(row.inTime) !== Boolean(row.outTime);
  if (partial || (planned && (!row.inTime || !row.outTime))) {
    const missingIn = !row.inTime,
      missingOut = !row.outTime;
    return {
      status: 'missing',
      label:
        missingIn && missingOut
          ? '출퇴근 누락'
          : missingIn
            ? '출근 누락'
            : '퇴근 누락',
      missingIn,
      missingOut,
      plannedStart: planned?.plannedStart,
    };
  }
  if (!person) return { status: 'unmatched', label: '직원 연결 필요' };
  if (!day) return { status: 'unknown', label: '스케줄 자료 없음' };
  if (!planned)
    return {
      status: row.inTime ? 'extra' : 'off',
      label: row.inTime ? '예정 외 근무' : '근무 예정 없음',
    };
  return { status: 'ok', label: '확인됨', plannedStart: planned.plannedStart };
}
export function reconcileDocuments(
  documents,
  snapshot,
  edits = {},
  matches = {},
  range = {},
) {
  const periods = documents
    .flatMap((doc) => doc.rows.map((r) => r.date))
    .sort();
  const from = range.from || periods[0] || '',
    to = range.to || periods.at(-1) || '';
  const allDates = Object.keys(snapshot.days || {}).filter(
    (date) => date >= from && date <= to,
  );
  const duplicates = new Map();
  const linked = documents.map((doc) => ({
    ...doc,
    person: matchPerson(doc, snapshot.people || [], matches),
  }));
  const existingDates = new Set(
    linked
      .filter((doc) => doc.person && doc.recognized)
      .flatMap((doc) => doc.rows.map((row) => doc.person.key + ':' + row.date)),
  );
  const prepared = linked
    .map((doc) => {
      const person = doc.person;
      const rateEdit = edits[`rate:${doc.id}`];
      const rate =
        rateEdit && Object.hasOwn(rateEdit, 'value')
          ? rateEdit.value
          : doc.hourlyRate;
      const rows = [...doc.rows];
      if (doc.recognized && person) {
        for (const date of allDates) {
          const key = person.key + ':' + date;
          if (
            !existingDates.has(key) &&
            snapshot.days[date].entries.some((p) => p.key === person.key)
          ) {
            existingDates.add(key);
            rows.push({
              id: `${doc.id}:missing:${date}`,
              date,
              sourceRow: null,
              inTime: '',
              outTime: '',
              note: '',
              original: { inTime: '', outTime: '', note: '' },
            });
          }
        }
      }
      for (const row of rows) {
        const key = (person?.key || doc.id) + ':' + row.date;
        duplicates.set(key, (duplicates.get(key) || 0) + 1);
      }
      return { ...doc, person, hourlyRate: rate, rows };
    })
    .map((doc) => {
      const { person, hourlyRate: rate } = doc;
      const effectiveRows = doc.rows
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((original) => {
          const change = edits[original.id] || {};
          const row = { ...original, ...change };
          if (row.excludeDuplicate) {
            row.inTime = '';
            row.outTime = '';
            row.noWork = true;
            row.note =
              '중복 근무 제외' + (original.note ? ' · ' + original.note : '');
          }
          const key = person
            ? `${person.key}:${row.date}`
            : `${doc.id}:${row.date}`;
          const day = snapshot.days?.[row.date];
          const punch = day?.entries.find(
            (entry) => entry.key === person?.key,
          )?.punch;
          const appFilled = [];
          if (
            doc.recognized &&
            person &&
            punch &&
            !punch.review &&
            !row.noWork &&
            row.date >= from &&
            row.date <= to &&
            row.date <= snapshot.workDate &&
            duplicates.get(key) === 1
          ) {
            for (const field of ['inTime', 'outTime']) {
              if (
                timeMinutes(row[field]) === null &&
                !Object.hasOwn(change, field) &&
                timeMinutes(punch[field]) !== null
              ) {
                row[field] = punch[field];
                appFilled.push(field);
              }
            }
          }
          const minutes = workedMinutes(row.inTime, row.outTime);
          function payClock(field, payField) {
            if (row.excludeDuplicate) return '';
            if (!Object.hasOwn(original, payField)) return row[field];
            if (
              invalidClock(original[payField]) &&
              (timeMinutes(row[field]) !== null || Object.hasOwn(change, field))
            )
              return row[field];
            if (
              row[field] !== original[field] &&
              (!original[payField] || original[payField] === original[field])
            )
              return row[field];
            return original[payField];
          }
          const payIn = payClock('inTime', 'payIn');
          const payOut = payClock('outTime', 'payOut');
          const payMinutes = workedMinutes(payIn, payOut);
          const inspection = inspectRow(
            { ...row, payIn, payOut },
            day,
            person,
            snapshot.workDate,
          );
          if (appFilled.length) {
            const source =
              appFilled.length === 2
                ? '앱 출퇴근'
                : appFilled[0] === 'inTime'
                  ? '앱 출근'
                  : '앱 퇴근';
            inspection.label =
              inspection.status === 'ok'
                ? source + ' 보완'
                : source + ' · ' + inspection.label;
          } else if (punch?.review && inspection.status === 'missing')
            inspection.label = '여러 출퇴근 기록 · 확인 필요';
          const changed =
            (Object.hasOwn(original, 'payIn') && payIn !== original.payIn) ||
            (Object.hasOwn(original, 'payOut') && payOut !== original.payOut) ||
            ['inTime', 'outTime', 'note', 'noWork'].some(
              (field) => row[field] !== original[field],
            );
          return {
            ...row,
            ...inspection,
            appFilled,
            payIn,
            payOut,
            payMinutes,
            minutes,
            amount:
              rate > 0
                ? calculatePay(payMinutes, rate)
                : changed
                  ? null
                  : (original.amount ?? null),
            changed,
            duplicateKey: key,
            added: original.sourceRow === null,
          };
        });
      return { ...doc, person, hourlyRate: rate, rows: effectiveRows };
    });
  const intervals = new Map();
  for (const doc of prepared) {
    for (const row of doc.rows) {
      if (duplicates.get(row.duplicateKey) <= 1) continue;
      row.duplicate = true;
      if (row.noWork || row.status === 'invalid') continue;
      row.status = 'duplicate';
      row.label = '같은 직원·날짜 중복';
      const clock = timeMinutes(row.payIn);
      if (clock === null || !row.payMinutes) continue;
      // Attendance belongs to the business day beginning at noon.
      const start = clock < 720 ? clock + 1440 : clock;
      const end = start + row.payMinutes;
      const prior = intervals.get(row.duplicateKey) || [];
      for (const interval of prior) {
        if (start < interval.end && interval.start < end) {
          interval.row.overlap = row.overlap = true;
          interval.row.label = row.label = '급여 시간 겹침 · 확인 필요';
        }
      }
      prior.push({ row, start, end });
      intervals.set(row.duplicateKey, prior);
    }
  }
  const matchedKeys = new Set(
    prepared.filter((d) => d.person).map((d) => d.person.key),
  );
  const missingPeople = new Map();
  for (const date of allDates)
    for (const person of snapshot.days[date].entries) {
      if (!matchedKeys.has(person.key) && date <= snapshot.workDate) {
        const item = missingPeople.get(person.key) || { ...person, dates: [] };
        item.dates.push(date);
        missingPeople.set(person.key, item);
      }
    }
  return {
    documents: prepared,
    missingPeople: [...missingPeople.values()],
    from,
    to,
  };
}
export function validateEdits(documents) {
  if (documents.some((doc) => doc.rows.some((r) => r.status === 'invalid')))
    throw Error('시간 형식이 올바르지 않은 칸을 먼저 수정해 주세요.');
  if (documents.some((doc) => doc.rows.some((r) => r.overlap)))
    throw Error(
      '같은 직원의 급여 시간이 겹칩니다. 해당 행의 시간을 수정하거나 중복 근무를 제외하세요.',
    );
}
