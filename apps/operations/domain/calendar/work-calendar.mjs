import {
  requireManager,
  isManager,
  isWorkforceMember,
  isCalendarMember,
  calendarMemberOrder,
} from '../accounts/access.mjs';
import { rosterUser, removeRosterEmployee } from '../attendance/workforce.mjs';
import { workdayDate } from '../assignments/rotation.mjs';
import { validPlannedStart, defaultPlannedStart } from '../attendance/planned-start.mjs';

export const calendarState = (store) =>
  (store.workCalendar ??= { days: {}, closedDates: {} });
const normalized = (name) =>
  String(name || '')
    .normalize('NFKC')
    .trim();
export function validCalendarDate(date) {
  if (
    typeof date !== 'string' ||
    !/^20\d{2}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    throw Error('날짜를 확인하세요.');
  return date;
}
export function saveCalendarDay(store, actor, body, now = Date.now()) {
  requireManager(actor);
  const date = validCalendarDate(body.date),
    state = calendarState(store),
    previous = state.days[date];
  const previousEntries = calendarEntries(store, date);
  if (date < workdayDate(now)) throw Error('지난 근무일은 수정할 수 없습니다.');
  if ((previous?.revision || 0) !== body.revision)
    throw Error('다른 기기에서 이 날짜를 수정했습니다. 다시 선택하세요.');
  if (
    !Array.isArray(body.userIds) ||
    !Array.isArray(body.guests) ||
    body.userIds.length + body.guests.length > 100
  )
    throw Error('하루 근무 인원은 100명까지 등록하세요.');
  const ids = [...new Set(body.userIds)];
  const entries = ids.map((id) => {
    const user = store.users.find((u) => u.id === id);
    if (
      !user ||
      !isCalendarMember(user) ||
      (user.disabled && !previousEntries.some((e) => e.userId === id))
    )
      throw Error('가입된 활성 직원을 선택하세요.');
    return {
      id:
        previousEntries.find((e) => e.userId === id)?.id || crypto.randomUUID(),
      userId: id,
      plannedStart: validPlannedStart(
        body.plannedStarts?.[id] ??
          previousEntries.find((e) => e.userId === id)?.plannedStart ??
          defaultPlannedStart(user),
      ),
    };
  });
  const names = new Set(
    entries.map((e) =>
      normalized(store.users.find((u) => u.id === e.userId).name),
    ),
  );
  const entryIds = new Set(entries.map((e) => e.id));
  for (const guest of body.guests) {
    const name = normalized(guest.name);
    const account = store.users.find((u) => normalized(u.name) === name);
    const plannedStart = validPlannedStart(
      guest.plannedStart ??
        previousEntries.find(
          (e) => e.id === guest.id || (account && e.userId === account.id),
        )?.plannedStart ??
        defaultPlannedStart(account || guest),
    );
    if (
      !name ||
      name.length > 20 ||
      /[\n\r\t]/.test(name) ||
      !['newcomer', 'employee'].includes(guest.role)
    )
      throw Error('직원 이름과 등급을 확인하세요.');
    if (
      typeof guest.id !== 'string' ||
      !/^[a-zA-Z0-9-]{8,80}$/.test(guest.id) ||
      entryIds.has(guest.id)
    )
      throw Error('직원을 다시 선택하세요.');
    if (names.has(name)) throw Error('같은 이름이 이미 등록되어 있습니다.');
    if (account) {
      if (!isCalendarMember(account))
        throw Error(
          '근무 스케줄에는 신입·직원·관리자·남직원만 추가할 수 있습니다.',
        );
      if (account.disabled) throw Error('비활성 계정은 추가할 수 없습니다.');
      if (entries.some((e) => e.userId === account.id))
        throw Error('같은 직원이 이미 등록되어 있습니다.');
      entries.push({
        id:
          previousEntries.find((e) => e.userId === account.id)?.id || guest.id,
        userId: account.id,
        plannedStart,
      });
    } else entries.push({ id: guest.id, name, role: guest.role, plannedStart });
    names.add(name);
    entryIds.add(guest.id);
  }
  if (!previous && Object.keys(state.days).length >= 1500)
    throw Error('근무 스케줄 저장 한도에 도달했습니다.');
  state.days[date] = {
    revision: (previous?.revision || 0) + 1,
    entries,
    updatedAt: now,
    updatedBy: { id: actor.id, name: actor.name },
  };
  // Only pending rows introduced by this calendar are removed automatically.
  if (store.shift.date === date) {
    const previousKeys = new Set(
      previousEntries.map((e) =>
        e.userId ? 'user:' + e.userId : 'guest:' + e.id,
      ),
    );
    const readdedKeys = new Set(
      entries
        .map((e) => (e.userId ? 'user:' + e.userId : 'guest:' + e.id))
        .filter((key) => !previousKeys.has(key)),
    );
    store.shift.calendarExcluded = (store.shift.calendarExcluded || []).filter(
      (key) => !readdedKeys.has(key),
    );
    const readdedIds = new Set(
      entries
        .filter((e) => !previousEntries.some((old) => old.id === e.id))
        .map((e) => e.id),
    );
    store.shift.calendarImported = (store.shift.calendarImported || []).filter(
      (id) => !readdedIds.has(id),
    );
    const allowed = new Set(entries.map((e) => e.id));
    for (const employee of [...store.shift.employees])
      if (
        employee.calendarEntryId &&
        !allowed.has(employee.calendarEntryId) &&
        employee.attendance === 'pending' &&
        !employee.attendanceEntries?.length
      )
        removeRosterEmployee(store, actor, employee.id);
  }
  syncWorkCalendar(store, now);
  if (store.shift.date === date) {
    for (const employee of store.shift.employees) {
      const entry = entries.find(
        (e) =>
          e.id === employee.calendarEntryId ||
          (e.userId && e.userId === employee.userId),
      );
      if (entry) employee.plannedStart = entry.plannedStart;
    }
  }
}

export function setRosterPlannedStart(store, actor, body, now = Date.now()) {
  requireManager(actor);
  const employee = store.shift.employees.find((e) => e.id === body.id);
  if (!employee) throw Error('근무 명단이 변경되었습니다. 다시 확인하세요.');
  const plannedStart = validPlannedStart(body.plannedStart);
  if (validPlannedStart(employee.plannedStart) !== body.previousStart)
    throw Error('다른 기기에서 출근시간을 변경했습니다. 다시 선택하세요.');
  employee.plannedStart = plannedStart;
  const day = calendarState(store).days[store.shift.date];
  const entry = day?.entries.find(
    (e) =>
      e.id === employee.calendarEntryId ||
      (e.userId && e.userId === employee.userId),
  );
  if (entry) {
    entry.plannedStart = plannedStart;
    day.revision++;
    day.updatedAt = now;
    day.updatedBy = { id: actor.id, name: actor.name };
  }
}
function calendarAccounts(users) {
  const byId = new Map(),
    byName = new Map();
  for (const user of users) {
    // Match the first account just as Array.find did, including legacy names.
    if (!byId.has(user.id)) byId.set(user.id, user);
    const name = normalized(user.name);
    if (!byName.has(name)) byName.set(name, user);
  }
  return { byId, byName };
}
function projectCalendarEntries(entries, accounts) {
  return entries
    .map((entry) => {
      const account = entry.userId
        ? accounts.byId.get(entry.userId)
        : accounts.byName.get(normalized(entry.name));
      return {
        ...entry,
        userId: account?.id || entry.userId || null,
        name: account?.name || entry.name || '삭제된 계정',
        role: account?.role || entry.role || 'employee',
        additionalRoles:
          (account ? account.additionalRoles : entry.additionalRoles) || [],
        plannedStart: validPlannedStart(
          entry.plannedStart ?? defaultPlannedStart(account || entry),
        ),
        disabled: !!account?.disabled || (!!entry.userId && !account),
      };
    })
    .filter(isCalendarMember)
    .sort(calendarMemberOrder);
}
export function calendarEntries(store, date) {
  return projectCalendarEntries(
    calendarState(store).days[date]?.entries || [],
    calendarAccounts(store.users),
  );
}
function candidates(store) {
  const shift = store.shift,
    state = calendarState(store),
    imported = new Set(shift.calendarImported || []),
    excluded = new Set(shift.calendarExcluded || []);
  if (state.closedDates[shift.date]) return [];
  return calendarEntries(store, shift.date).filter(
    (e) =>
      isWorkforceMember(e) &&
      !e.disabled &&
      !imported.has(e.id) &&
      !excluded.has(e.userId ? 'user:' + e.userId : 'guest:' + e.id),
  );
}
export function needsCalendarSync(store) {
  return candidates(store).some(
    (entry) =>
      store.shift.employees.length < 100 ||
      store.shift.employees.some(
        (e) =>
          e.calendarEntryId === entry.id ||
          (entry.userId && rosterUser(store.users, e)?.id === entry.userId) ||
          (!entry.userId &&
            !e.userId &&
            normalized(e.name) === normalized(entry.name)),
      ),
  );
}
export function syncWorkCalendar(store, now = Date.now()) {
  const shift = store.shift;
  shift.calendarImported ??= [];
  for (const entry of candidates(store)) {
    const existing = shift.employees.find(
      (e) =>
        e.calendarEntryId === entry.id ||
        (entry.userId && rosterUser(store.users, e)?.id === entry.userId) ||
        (!entry.userId &&
          !e.userId &&
          normalized(e.name) === normalized(entry.name)),
    );
    if (!existing) {
      if (shift.employees.length >= 100) continue;
      shift.employees.push({
        id: crypto.randomUUID(),
        userId: entry.userId,
        name: entry.name,
        role: entry.role,
        plannedStart: validPlannedStart(entry.plannedStart),
        attendance: 'pending',
        fixedTable: null,
        blockedTables: [],
        attendanceEntries: [],
        calendarEntryId: entry.id,
        addedSource: 'calendar',
        addedAt: now,
        addedBy: 'calendar',
      });
    } else {
      existing.calendarEntryId = entry.id;
      existing.plannedStart = validPlannedStart(entry.plannedStart);
    }
    shift.calendarImported.push(entry.id);
  }
}
export function calendarSnapshot(store, actor, visibility) {
  const manager = isManager(actor);
  const full = manager || visibility === 'all';
  // Build lookup maps once per authorized snapshot, never cache across writes.
  const accounts = calendarAccounts(store.users);
  return {
    visibility: full ? 'all' : 'own',
    days: Object.fromEntries(
      Object.entries(calendarState(store).days).map(([date, day]) => [
        date,
        {
          revision: manager ? day.revision : undefined,
          entries: projectCalendarEntries(day.entries || [], accounts).filter(
            (e) => full || e.userId === actor.id,
          ),
          closed: !!store.workCalendar.closedDates[date],
        },
      ]),
    ),
  };
}
