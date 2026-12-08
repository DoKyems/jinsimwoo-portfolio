import {
  requireManager,
  isWorkforceMember,
  isCalendarMember,
  isMaster,
  isMaleStaff,
} from '../accounts/access.mjs';
import { setAttendance, recordTime } from '../assignments/rotation.mjs';
import { validPlannedStart } from './planned-start.mjs';

const normalized = (value) =>
  String(value || '')
    .normalize('NFKC')
    .trim();
export function rosterUser(users, employee) {
  if (employee.userId)
    return users.find((u) => u.id === employee.userId) || null;
  const matches = users.filter(
    (u) => normalized(u.name) === normalized(employee.name),
  );
  return matches.length === 1 ? matches[0] : null;
}

// Backfill current legacy rows without changing their assignment IDs. Historical
// rows are linked only when the account predates the shift and has not changed.
export function linkWorkforce(store, now = Date.now()) {
  if (
    store.shift.employees.some(
      (e) => !isWorkforceMember(rosterUser(store.users, e) || e),
    )
  ) {
    // Settle the previously saved roster before adopting new role eligibility.
    // This also preserves time for support roles present in legacy shifts.
    recordTime(
      store.shift,
      now,
      store.shift.employees.filter((e) => e.attendance === 'present'),
    );
  }
  for (const shift of [store.shift, ...(store.archives || [])]) {
    for (const employee of [
      ...shift.employees,
      ...(shift.removedEmployees || []),
    ]) {
      if (employee.userId) {
        if (shift === store.shift)
          employee.role =
            rosterUser(store.users, employee)?.role ||
            employee.role ||
            'employee';
        continue;
      }
      const user = rosterUser(store.users, employee);
      if (!user) continue;
      if (
        shift !== store.shift &&
        (!user.createdAt ||
          !shift.completedAt ||
          user.createdAt > shift.completedAt ||
          (user.updatedAt || 0) > shift.completedAt)
      )
        continue;
      employee.userId = user.id;
      if (shift === store.shift) employee.role = user.role;
    }
  }
  reconcileWorkforce(store, now);
}

export function reconcileWorkforce(store, now = Date.now()) {
  const shift = store.shift;
  const excluded = shift.employees.filter(
    (e) => !isWorkforceMember(rosterUser(store.users, e) || e),
  );
  const ids = new Set(excluded.map((e) => e.id));
  if (ids.size) {
    recordTime(shift, now);
    shift.removedEmployees ??= [];
    for (const employee of excluded) {
      for (const entry of employee.attendanceEntries || []) {
        if (entry.outAt === null)
          Object.assign(entry, {
            outAt: now,
            outBy: null,
            outByName: '등급 변경',
            outSource: 'workforce-excluded',
          });
      }
      if (
        employee.attendanceEntries?.length ||
        shift.statistics?.[employee.id] ||
        employee.attendance !== 'pending'
      ) {
        shift.removedEmployees = shift.removedEmployees.filter(
          (e) => e.id !== employee.id,
        );
        shift.removedEmployees.push({
          ...employee,
          attendance: 'left',
          fixedTable: null,
          blockedTables: [],
        });
      }
    }
    shift.employees = shift.employees.filter((e) => !ids.has(e.id));
    for (const [table, values] of Object.entries(shift.assignments || {}))
      shift.assignments[table] = values.filter((id) => !ids.has(id));
    shift.waiting = (shift.waiting || []).filter((id) => !ids.has(id));
    for (const column of shift.schedule?.columns || []) {
      let changed = false;
      for (const field of ['entries', 'cellVersions', 'appliedEntries'])
        for (const id of ids)
          if (Object.hasOwn(column[field] || {}, id)) {
            delete column[field][id];
            changed = true;
          }
      if (changed) column.revision = (column.revision || 0) + 1;
    }
    shift.assignmentRevision = (shift.assignmentRevision || 0) + 1;
    shift.planRevision = (shift.planRevision || 0) + 1;
    shift.plannedRounds = {};
  }
  // Keep historical records; remove current/future plans so changing a role back
  // does not silently re-enrol someone in a shift they no longer work.
  for (const [date, day] of Object.entries(store.workCalendar?.days || {})) {
    if (date < shift.date) continue;
    const entries = day.entries.filter((e) =>
      isCalendarMember(rosterUser(store.users, e) || e),
    );
    if (entries.length !== day.entries.length) {
      day.entries = entries;
      day.revision = (day.revision || 0) + 1;
    }
  }
}

export function addRosterUsers(
  store,
  actor,
  userIds,
  expectedShift,
  now = Date.now(),
  plannedStart,
) {
  requireManager(actor);
  if (plannedStart !== undefined) validPlannedStart(plannedStart);
  if (!expectedShift || expectedShift !== store.shift.id)
    throw Error('근무가 변경됐습니다. 최신 화면에서 다시 선택하세요.');
  if (
    !Array.isArray(userIds) ||
    !userIds.length ||
    userIds.length > 100 ||
    userIds.some((id) => typeof id !== 'string')
  )
    throw Error('가입된 직원을 선택하세요.');
  const users = [...new Set(userIds)].map((id) =>
    store.users.find((u) => u.id === id && !u.disabled && isWorkforceMember(u)),
  );
  if (users.some((u) => !u))
    throw Error('근무 명단에는 신입·직원·관리자만 추가할 수 있습니다.');
  const shift = store.shift;
  const added = users.filter(
    (u) =>
      !shift.employees.some((e) => rosterUser(store.users, e)?.id === u.id),
  );
  if (shift.employees.length + added.length > 100)
    throw Error('근무 명단은 최대 100명입니다.');
  for (const user of added) {
    const previous = (shift.removedEmployees || []).find(
      (e) => e.userId === user.id,
    );
    const employee = previous || {
      id: crypto.randomUUID(),
      userId: user.id,
      fixedTable: null,
      blockedTables: [],
      attendanceEntries: [],
    };
    Object.assign(employee, {
      name: user.name,
      role: user.role,
      attendance: 'pending',
      addedAt: now,
      addedBy: actor.id,
      plannedStart: validPlannedStart(plannedStart ?? employee.plannedStart),
    });
    shift.removedEmployees = (shift.removedEmployees || []).filter(
      (e) => e.id !== employee.id,
    );
    shift.employees.push(employee);
  }
  linkWorkforce(store);
}

export function markAttendance(store, actor, id, attendance, now = Date.now()) {
  requireManager(actor);
  const employee = store.shift.employees.find((e) => e.id === id);
  if (!employee) throw Error('직원을 찾을 수 없습니다.');
  const user = rosterUser(store.users, employee);
  if (!isWorkforceMember(user || employee))
    throw Error('이 등급은 출근 관리 대상이 아닙니다.');
  if (
    attendance === 'present' &&
    (user?.disabled || (employee.userId && !user))
  )
    throw Error('비활성 계정은 출근 처리할 수 없습니다.');
  const previous = employee.attendance;
  setAttendance(store.shift, id, attendance, now);
  if (previous === attendance) return;
  recordAttendanceTransition(employee, actor, previous, attendance, now);
}

function recordAttendanceTransition(
  employee,
  actor,
  previous,
  attendance,
  now,
) {
  employee.punchRevision = (employee.punchRevision || 0) + 1;
  employee.attendanceEntries ??= [];
  const open = employee.attendanceEntries.findLast(
    (entry) => entry.outAt === null,
  );
  if (previous === 'present' && open)
    Object.assign(open, {
      outAt: now,
      outBy: actor.id,
      outByName: actor.name,
      outSource: 'attendance',
    });
  if (attendance === 'present')
    employee.attendanceEntries.push({
      inAt: now,
      inBy: actor.id,
      inByName: actor.name,
      outAt: null,
      outBy: null,
    });
}

function ownPunchTarget(store, user) {
  const shift = store.shift;
  if (
    !user ||
    user.disabled ||
    (!isCalendarMember(user) && !isMaster(user)) ||
    store.workCalendar?.closedDates?.[shift.date]
  )
    return null;
  if (isWorkforceMember(user))
    return shift.employees.find((e) => e.userId === user.id) || null;
  const saved = shift.supportAttendance?.find((e) => e.userId === user.id);
  if (saved) return saved;
  if (
    (!isMaster(user) || isMaleStaff(user)) &&
    !store.workCalendar?.days?.[shift.date]?.entries.some(
      (e) => e.userId === user.id,
    )
  )
    return null;
  return {
    id: user.id,
    userId: user.id,
    name: user.name,
    attendance: 'pending',
  };
}

export function ownAttendance(store, user) {
  const target = ownPunchTarget(store, user);
  if (!target) return null;
  const last = target.attendanceEntries?.at(-1);
  return {
    status: target.attendance,
    revision: target.punchRevision || 0,
    inAt: last?.inAt ?? null,
    outAt: last?.outAt ?? null,
    canResume: target.attendance === 'left' && last?.outSource === 'attendance',
  };
}

export function punchOwnAttendance(store, user, body, now = Date.now()) {
  const shift = store.shift;
  const target = ownPunchTarget(store, user);
  if (
    !target ||
    body.shiftId !== shift.id ||
    body.revision !== (target.punchRevision || 0)
  )
    throw Error('근무 상태가 바뀌었습니다. 새로고침 후 다시 확인하세요.');
  const previous = target.attendance;
  const last = target.attendanceEntries?.at(-1);
  const command = body.command;
  if (
    !(
      (command === 'in' && previous === 'pending') ||
      (command === 'out' && previous === 'present') ||
      (command === 'resume' &&
        previous === 'left' &&
        last?.outSource === 'attendance')
    )
  )
    throw Error('현재 출퇴근 상태를 확인하세요.');
  const status = command === 'out' ? 'left' : 'present';
  if (isWorkforceMember(user)) setAttendance(shift, target.id, status, now);
  else {
    shift.supportAttendance ??= [];
    if (!shift.supportAttendance.includes(target))
      shift.supportAttendance.push(target);
    target.attendance = status;
  }
  if (command === 'resume') {
    Object.assign(last, { outAt: null, outBy: null });
    delete last.outSource;
    delete last.outByName;
    target.punchRevision = (target.punchRevision || 0) + 1;
  } else recordAttendanceTransition(target, user, previous, status, now);
  return target;
}

export function removeRosterEmployee(store, actor, id) {
  requireManager(actor);
  const shift = store.shift,
    employee = shift.employees.find((e) => e.id === id);
  if (!employee) throw Error('명단이 변경됐습니다. 다시 확인하세요.');
  if (employee.attendance === 'present')
    throw Error('퇴근 처리 후 근무 명단에서 제외하세요.');
  shift.calendarExcluded ??= [];
  const personKey = employee.userId
    ? 'user:' + employee.userId
    : employee.calendarEntryId
      ? 'guest:' + employee.calendarEntryId
      : null;
  if (personKey && !shift.calendarExcluded.includes(personKey))
    shift.calendarExcluded.push(personKey);
  shift.removedEmployees ??= [];
  shift.removedEmployees = shift.removedEmployees.filter((e) => e.id !== id);
  if (
    employee.attendance === 'left' ||
    employee.attendanceEntries?.length ||
    shift.statistics?.[id]
  )
    shift.removedEmployees.push({
      ...employee,
      fixedTable: null,
      blockedTables: [],
    });
  shift.employees = shift.employees.filter((e) => e.id !== id);
}

export function closeAttendance(shift, actor, now) {
  for (const employee of [
    ...shift.employees,
    ...(shift.supportAttendance || []),
  ]) {
    for (const entry of employee.attendanceEntries || []) {
      if (entry.outAt === null)
        Object.assign(entry, {
          outAt: now,
          outBy: actor.id,
          outByName: actor.name,
          outSource: 'finish-shift',
        });
    }
  }
}

// A manager-only view of the existing retained workdays. Never expose accounts,
// phone numbers, authentication data, or unrelated coworkers in these records.
export function workHistory(store) {
  /** @type {Record<string, any[]>} */
  const history = {};
  for (const shift of [store.shift, ...(store.archives || [])]) {
    const removed = shift.removedEmployees || [];
    for (const employee of [...shift.employees, ...removed, ...(shift.supportAttendance || [])]) {
      if (!employee.userId) continue;
      const entries = employee.attendanceEntries || [],
        stat = shift.statistics?.[employee.id];
      const worked =
        entries.length > 0 ||
        employee.attendance === 'present' ||
        employee.attendance === 'left' ||
        (stat?.work || 0) + (stat?.rest || 0) > 0;
      const first = entries[0],
        last = entries.at(-1);
      (history[employee.userId] ??= []).push({
        shiftId: shift.id,
        date: shift.date,
        name: employee.name,
        current: shift === store.shift,
        removed: removed.includes(employee),
        attendance: employee.attendance,
        worked,
        inAt: first?.inAt || null,
        outAt: last?.outAt || null,
        outSource: last?.outSource || null,
        attendanceEvents: entries
          .flatMap((entry) => [
            {
              kind: '출근 체크',
              at: entry.inAt,
              by:
                entry.inByName ||
                store.users.find((u) => u.id === entry.inBy)?.name ||
                '관리자',
            },
            ...(entry.outAt === null
              ? []
              : [
                  {
                    kind:
                      entry.outSource === 'workforce-excluded'
                        ? '근무 대상 제외'
                        : entry.outSource === 'finish-shift'
                          ? '근무 마무리'
                          : '퇴근 처리',
                    at: entry.outAt,
                    by:
                      entry.outByName ||
                      store.users.find((u) => u.id === entry.outBy)?.name ||
                      '관리자',
                  },
                ]),
          ])
          .slice(-100),
        attendanceMinutes: entries.reduce(
          (sum, e) =>
            sum +
            (e.outAt === null ? 0 : Math.max(0, e.outAt - e.inAt) / 60000),
          0,
        ),
        tableMinutes: Math.round(stat?.work || 0),
        waitingMinutes: Math.round(stat?.rest || 0),
      });
    }
  }
  return history;
}
