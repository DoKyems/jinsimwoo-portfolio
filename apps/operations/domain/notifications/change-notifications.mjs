import { assignmentId, assignedTable } from '../assignments/rotation.mjs';
import {
  addNotice,
  enqueueRotation,
  notifyStaff,
  staffRecipients,
  managerRecipients,
} from './notifications.mjs';
import { isMaleStaff, requireManager } from '../accounts/access.mjs';
import { receivesDailyOperationsNotice } from './daily-operations-audience.mjs';

export function describeChange(s, before, kind, now = Date.now()) {
  const shift = s.shift;
  const people = new Map(
    [...before.employees, ...shift.employees].map((e) => [e.id, e]),
  );
  const changes = [...people.values()].flatMap((e) => {
    const from = assignedTable(before, e.id),
      to = assignedTable(shift, e.id);
    return from === to ? [] : [{ employeeId: e.id, name: e.name, from, to }];
  });
  const tableChanges = shift.tables.flatMap((t) => {
    const old = before.tables.find((x) => x.id === t.id);
    if (old?.active === t.active && old?.capacity === t.capacity) return [];
    return [{ tableId: t.id, active: t.active, capacity: t.capacity }];
  });
  if (
    !changes.length &&
    !tableChanges.length &&
    !['schedule-apply', 'schedule-auto'].includes(kind)
  )
    return null;
  const id = assignmentId(shift);
  const change = {
    id,
    assignmentId: id,
    at: now,
    kind,
    changes,
    tableChanges,
    before: structuredClone(before.assignments),
    after: structuredClone(shift.assignments),
    manual: kind !== 'automatic',
  };
  shift.lastChange = change;
  return change;
}
export function notificationDraft(s, change = s.shift.lastChange) {
  if (!change || change.assignmentId !== assignmentId(s.shift)) return null;
  const all = ['schedule-apply', 'schedule-auto'].includes(change.kind);
  return {
    changeId: change.id,
    assignmentId: change.assignmentId,
    kind: change.kind,
    changes: change.changes,
    tableChanges: change.tableChanges,
    managerRecipients: managerRecipients(s),
    selectedEmployeeIds: staffRecipients(s)
      .filter(
        (r) =>
          r.userId &&
          (all || change.changes.some((c) => c.employeeId === r.employeeId)),
      )
      .map((r) => r.employeeId),
  };
}
export function notifyChange(s, actor, body, now = Date.now()) {
  requireManager(actor);
  if (body.assignmentId !== assignmentId(s.shift))
    throw Error('배정이 변경됐습니다. 최신 알림 창에서 다시 선택하세요.');
  if (typeof body.managers !== 'boolean' || !Array.isArray(body.employeeIds))
    throw Error('알림 대상을 확인하세요.');
  const change = s.shift.lastChange;
  if (
    body.managers &&
    (!change ||
      body.changeId !== change.id ||
      change.assignmentId !== body.assignmentId)
  )
    throw Error('변경 내역이 갱신됐습니다. 다시 선택하세요.');
  let result = { sent: 0, devices: 0, skipped: 0, managers: 0 };
  if (body.employeeIds.length)
    result = {
      ...result,
      ...notifyStaff(s, actor, body.employeeIds, body.assignmentId, now),
    };
  if (body.managers) {
    const added = enqueueRotation(
      s,
      { ...change, id: 'change:' + change.id, manual: true, at: now },
      now,
    );
    if (added) result.managers = managerRecipients(s).length;
  }
  return result;
}
export function notifyAttendanceActivity(s, employee, now = Date.now()) {
  if (!employee || employee.attendance !== 'present') return false;
  const account =
    employee.userId && s.users.find((u) => u.id === employee.userId);
  if (isMaleStaff(account || employee)) return false;
  const checkedInAt = employee.attendanceEntries?.at(-1)?.inAt ?? now;
  const count = s.shift.employees.filter(
    (e) => e.attendance === 'present',
  ).length;
  return addNotice(
    s,
    {
      id: `attendance:${s.shift.id}:${employee.id}:${checkedInAt}`,
      kind: 'attendance-activity',
      shiftId: s.shift.id,
      at: now,
      userIds: s.users
        .filter((u) => receivesDailyOperationsNotice(s, u, now))
        .map((u) => u.id),
      title: '진심우 · 출근 알림',
      body: `${employee.name} 출근 처리 · 출근 ${count}명`,
    },
    now,
  );
}
export function notifyOwnerActivity(s, text, now = Date.now()) {
  addNotice(
    s,
    {
      id: 'owner:' + crypto.randomUUID(),
      kind: 'owner-activity',
      shiftId: s.shift.id,
      at: now,
      userIds: s.users
        .filter((u) => u.role === 'owner' && !u.disabled)
        .map((u) => u.id),
      title: '진심우 · 매장 현황',
      body: text,
    },
    now,
  );
}
