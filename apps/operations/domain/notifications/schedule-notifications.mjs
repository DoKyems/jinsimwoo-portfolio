import { enqueueRotation } from './notifications.mjs';
import { applyLatestSchedule, scheduleColumns } from '../assignments/manual-schedule.mjs';
import { describeChange } from './change-notifications.mjs';

export const needsAutomaticSchedule = (store, now = Date.now()) =>
  scheduleColumns(store.shift).some((c) => c.status === 'draft' && c.at <= now);

export function syncAutomaticSchedule(store, now = Date.now()) {
  if (!needsAutomaticSchedule(store, now)) return { applied: false };
  const before = structuredClone(store.shift);
  const result = applyLatestSchedule(store, now);
  if (result.applied) {
    const change = describeChange(store, before, 'schedule-auto', now);
    enqueueRotation(
      store,
      { ...store.shift.lastRotation, changes: change.changes },
      now,
    );
  }
  return result;
}
