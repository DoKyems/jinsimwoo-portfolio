import { newShift, recordTime, workdayDate } from '../assignments/rotation.mjs';
import { requireManager } from '../accounts/access.mjs';
import { closeAttendance } from './workforce.mjs';
import { archiveWorkShift } from './payroll-attendance.mjs';

export const shiftActions = [
  'schedule-add',
  'schedule-time',
  'schedule-remove',
  'schedule-cell',
  'schedule-apply',
  'roster',
  'roster-users',
  'planned-start',
  'attendance',
  'remove-employee',
  'table',
  'interval',
  'start',
  'pause',
  'stop',
  'rotate',
  'move',
  'notify-staff',
  'notify-change',
  'roster-role',
  'finish-shift',
  'new-day',
];
export const hasShiftRecords = (shift) =>
  !!(
    shift.schedule?.columns?.length ||
    shift.employees.length ||
    shift.removedEmployees?.length ||
    shift.supportAttendance?.length ||
    shift.events.length ||
    shift.round
  );
export function resetShift(store, now = Date.now()) {
  const interval = store.shift.intervalMinutes;
  store.shift = newShift(now);
  store.shift.intervalMinutes = interval;
  store.outbox = [];
  store.notices = [];
}
export function advanceWorkday(store, now = Date.now()) {
  const targetDate = workdayDate(now);
  // Preserve active attendance when migrating from the former midnight boundary.
  if (store.shift.date > targetDate) {
    store.shift.date = targetDate;
    return;
  }
  if (store.shift.date === targetDate) return;
  if (hasShiftRecords(store.shift)) {
    const boundary = workdayCutoff(store.shift, now);
    finishShift(
      store,
      { id: 'system', name: '정오 근무 전환', role: 'owner' },
      store.shift.id,
      boundary,
    );
  }
  if (store.shift.date !== targetDate) resetShift(store, now);
}
export function workdayCutoff(shift, now = Date.now()) {
  const noon = Date.parse(shift.date + 'T12:00:00+09:00') + 86400000;
  const recorded = Math.max(
    shift.accountedAt || 0,
    ...shift.employees.flatMap((e) =>
      (e.attendanceEntries || []).flatMap((entry) => [
        entry.inAt || 0,
        entry.outAt || 0,
      ]),
    ),
  );
  return Math.min(now, Math.max(noon, recorded));
}
export function finishShift(store, actor, expectedId, now = Date.now()) {
  requireManager(actor);
  if (!expectedId || expectedId !== store.shift.id)
    throw Error('근무가 변경됐습니다. 최신 화면에서 다시 확인하세요.');
  const shift = store.shift;
  closeAttendance(shift, actor, now);
  recordTime(shift, now);
  shift.running = false;
  shift.nextAt = null;
  shift.remainingMs = null;
  shift.completedAt = now;
  shift.completedBy = { id: actor.id, name: actor.name };
  store.workCalendar ??= { days: {}, closedDates: {} };
  store.workCalendar.closedDates[shift.date] = {
    shiftId: shift.id,
    closedAt: now,
  };
  if (hasShiftRecords(shift)) {
    archiveWorkShift(store, shift);
  }
  resetShift(store, now);
}
