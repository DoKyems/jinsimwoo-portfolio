// Shift records and attendance. Assignments are entered and approved in manual-schedule.mjs.
import { isWorkforceMember } from '../accounts/access.mjs';
export const tableIds = [1, 2, 3, 4, 7, 8, 9];
const businessDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export const businessDate = (now = Date.now()) =>
  businessDateFormatter.format(new Date(now));
export const workdayDate = (now = Date.now()) =>
  businessDate(now - 12 * 3600000);
export function newShift(now = Date.now()) {
  return {
    id: crypto.randomUUID(),
    date: workdayDate(now),
    employees: [],
    tables: tableIds.map((id) => ({ id, active: false, capacity: 0 })),
    assignments: {},
    waiting: [],
    statistics: {},
    running: false,
    intervalMinutes: 30,
    nextAt: null,
    remainingMs: null,
    accountedAt: now,
    round: 0,
    events: [],
    schedule: { columns: [] },
    lastRotation: null,
  };
}
export const eligible = (shift) =>
  shift.employees.filter(
    (e) => e.attendance === 'present' && isWorkforceMember(e),
  );
export const requestedSeats = (shift) =>
  shift.tables.reduce((n, t) => n + (t.active ? t.capacity : 0), 0);
export const assignmentId = (shift) =>
  `${shift.id}:${shift.round}:${shift.assignmentRevision || 0}`;
export const assignedTable = (shift, id) => {
  const found = Object.entries(shift.assignments).find(([, ids]) =>
    ids.includes(id),
  );
  return found ? Number(found[0]) : null;
};
export function normalizeShift(shift, now = Date.now()) {
  if (
    shift.tables.length === tableIds.length &&
    shift.tables.every((t, i) => t.id === tableIds[i])
  )
    return shift;
  // If a rotation is overdue, account only up to that boundary before replaying it.
  const migrationAt =
    shift.running && shift.nextAt !== null
      ? Math.max(shift.accountedAt, Math.min(now, shift.nextAt))
      : now;
  recordTime(shift, migrationAt);
  shift.tables = tableIds.map(
    (id) =>
      shift.tables.find((t) => t.id === id) || {
        id,
        active: false,
        capacity: 0,
      },
  );
  shift.assignments = Object.fromEntries(
    tableIds.map((id) => [id, shift.assignments[id] || []]),
  );
  for (const employee of shift.employees) {
    if (!tableIds.includes(employee.fixedTable)) employee.fixedTable = null;
    employee.blockedTables = (employee.blockedTables || []).filter((id) =>
      tableIds.includes(id),
    );
  }
  shift.waiting = eligible(shift)
    .filter((e) => assignedTable(shift, e.id) === null)
    .map((e) => e.id);
  shift.assignmentRevision = (shift.assignmentRevision || 0) + 1;
  return shift;
}
export function moveEmployee(
  shift,
  employeeId,
  targetId,
  swapId = null,
  expectedFrom = undefined,
  now = Date.now(),
) {
  const employee = eligible(shift).find((e) => e.id === employeeId);
  if (!employee) throw Error('출근한 직원만 이동할 수 있습니다.');
  const from = assignedTable(shift, employeeId);
  if (expectedFrom !== undefined && from !== expectedFrom)
    throw Error('배정이 변경됐습니다. 다시 선택해 주세요.');
  if (from === targetId) return;
  const checkActiveTable = (target) => {
    if (target !== null && !shift.tables.find((t) => t.id === target)?.active)
      throw Error('활성 테이블로만 이동할 수 있습니다.');
  };
  checkActiveTable(targetId);
  let swap = null;
  if (swapId) {
    swap = eligible(shift).find((e) => e.id === swapId);
    if (
      !swap ||
      swap.id === employeeId ||
      assignedTable(shift, swap.id) !== targetId
    )
      throw Error('교체 대상의 배정이 변경됐습니다.');
    checkActiveTable(from);
  } else if (targetId !== null) {
    const table = shift.tables.find((t) => t.id === targetId);
    if ((shift.assignments[targetId] || []).length >= table.capacity)
      throw Error('정원이 찼습니다. 교체할 직원을 선택해 주세요.');
  }
  recordTime(shift, now);
  for (const id of [employeeId, ...(swap ? [swap.id] : [])]) {
    for (const key of Object.keys(shift.assignments))
      shift.assignments[key] = shift.assignments[key].filter((x) => x !== id);
  }
  if (targetId !== null) (shift.assignments[targetId] ??= []).push(employeeId);
  if (swap && from !== null) (shift.assignments[from] ??= []).push(swap.id);
  shift.waiting = eligible(shift)
    .filter((e) => assignedTable(shift, e.id) === null)
    .map((e) => e.id);
  shift.assignmentRevision = (shift.assignmentRevision || 0) + 1;
  shift.events.unshift({
    type: 'manual-move',
    at: now,
    employeeId,
    from,
    to: targetId,
    swapId: swap?.id || null,
  });
  shift.events = shift.events.slice(0, 200);
}
export function recordTime(shift, now, people = eligible(shift)) {
  if (!shift.running) {
    shift.accountedAt = now;
    return;
  }
  const minutes = Math.max(0, now - shift.accountedAt) / 60000;
  for (const employee of people) {
    const stat = (shift.statistics[employee.id] ??= {
      work: 0,
      rest: 0,
      tables: {},
      visits: {},
    });
    const table = Object.entries(shift.assignments).find(([, ids]) =>
      ids.includes(employee.id),
    )?.[0];
    if (table) {
      stat.work += minutes;
      stat.tables[table] = (stat.tables[table] || 0) + minutes;
    } else stat.rest += minutes;
  }
  shift.accountedAt = now;
}
// Successive shortest augmenting paths handle restrictive workers without greedy dead ends.
export function newcomerWarnings(shift) {
  return shift.tables
    .filter(
      (table) =>
        table.active &&
        (shift.assignments[table.id] || []).filter(
          (id) => shift.employees.find((e) => e.id === id)?.role === 'newcomer',
        ).length > 1,
    )
    .map(
      (table) =>
        table.id + '번 · 신입이 2명 이상입니다. 수동 배정은 유지됩니다.',
    );
}
export function setTable(shift, id, changes) {
  const table = shift.tables.find((t) => t.id === id);
  if (!table) throw new Error('테이블을 찾을 수 없어요.');
  const updated = { ...table, ...changes, id };
  if (
    !Number.isInteger(updated.capacity) ||
    updated.capacity < 0 ||
    updated.capacity > 100
  )
    throw new Error('상주 인원은 0~100명으로 설정해 주세요.');
  const total = shift.tables.reduce(
    (n, t) =>
      n +
      ((t.id === id ? updated : t).active
        ? t.id === id
          ? updated.capacity
          : t.capacity
        : 0),
    0,
  );
  if (total > eligible(shift).length)
    throw new Error(
      `출근 완료 인원 ${eligible(shift).length}명까지만 배정할 수 있어요.`,
    );
  Object.assign(table, updated);
}
export function setAttendance(shift, employeeId, attendance, now = Date.now()) {
  if (!['pending', 'present', 'left'].includes(attendance))
    throw new Error('출근 상태를 확인해 주세요.');
  const employee = shift.employees.find((e) => e.id === employeeId);
  if (!employee) throw new Error('직원을 찾을 수 없어요.');
  recordTime(shift, now);
  if (employee.attendance !== attendance)
    shift.assignmentRevision = (shift.assignmentRevision || 0) + 1;
  employee.attendance = attendance;
  if (attendance === 'present') {
    if (
      !Object.values(shift.assignments).flat().includes(employeeId) &&
      !shift.waiting.includes(employeeId)
    )
      shift.waiting.push(employeeId);
  } else {
    for (const ids of Object.values(shift.assignments)) {
      const index = ids.indexOf(employeeId);
      if (index >= 0) ids.splice(index, 1);
    }
    shift.waiting = shift.waiting.filter((id) => id !== employeeId);
  }
}
