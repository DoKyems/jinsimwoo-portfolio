import { assignedTable } from './rotation.mjs';
import { rosterUser } from '../attendance/workforce.mjs';

function ownPlan(plan, employee) {
  const present = employee?.attendance === 'present';
  const tableId = present ? assignedTable(plan, employee.id) : null;
  return {
    assignments: tableId == null ? {} : { [tableId]: [employee.id] },
    waiting: present && tableId == null ? [employee.id] : [],
    tables: [],
    warnings: [],
    at: plan.at ?? null,
    round: plan.round,
  };
}
export function personalView(store, user, forecasts) {
  const shift = store.shift;
  const employee = shift.employees.find(
    (e) => rosterUser(store.users, e)?.id === user.id,
  );
  return {
    shift: {
      id: shift.id,
      date: shift.date,
      running: shift.running,
      nextAt: shift.nextAt,
      remainingMs: shift.remainingMs,
      intervalMinutes: shift.intervalMinutes,
      round: shift.round,
      ...ownPlan(shift, employee),
      employees: employee
        ? [
            {
              id: employee.id,
              userId: user.id,
              name: user.name,
              role: user.role,
              attendance: employee.attendance,
              plannedStart: employee.plannedStart || '18:00',
            },
          ]
        : [],
      statistics: {},
      events: [],
      lastRotation: null,
    },
    ...(forecasts
      ? {
          next: ownPlan(forecasts.next, employee),
          afterNext: ownPlan(forecasts.afterNext, employee),
        }
      : {}),
  };
}
