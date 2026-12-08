import { isMaleStaff } from '../accounts/access.mjs';

/** Preview only the people scheduled for this date, preserving their order. */
export function calendarPreview(entries = []) {
  const male = [],
    managers = [],
    staff = [];
  for (const entry of entries) {
    if (isMaleStaff(entry)) male.push(entry);
    else if (entry.role === 'manager') managers.push(entry);
    else staff.push(entry);
  }
  return { male, managers, staff };
}
