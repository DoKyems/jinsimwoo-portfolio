import { tableIds, workdayDate } from '../assignments/rotation.mjs';
import { reservationTables } from './reservation-tables.mjs';

// null means follow the live operating day. Explicit calendar browsing stays
// on the chosen date, including across noon and after a suspended app resumes.
/** @param {number} now @param {string | null} [selectedDate] */
export const reservationDisplayDate = (now, selectedDate = null) =>
  selectedDate ?? workdayDate(now);

export function shiftReservationDate(date, amount) {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() + amount);
  return day.toISOString().slice(0, 10);
}

export function dailyReservationView(reservations, date) {
  const seen = new Set();
  const bookings = (reservations || [])
    .filter((r) => {
      if (r.date !== date || (r.id && seen.has(r.id))) return false;
      if (r.id) seen.add(r.id);
      return true;
    })
    .sort(
      (a, b) =>
        a.time.localeCompare(b.time) || a.name.localeCompare(b.name, 'ko'),
    );
  const byTable = Object.fromEntries(tableIds.map((id) => [id, []]));
  let guests = 0;
  for (const booking of bookings) {
    for (const id of reservationTables(booking)) byTable[id].push(booking);
    guests +=
      Number.isInteger(booking.guests) && booking.guests > 0
        ? booking.guests
        : 0;
  }
  return { bookings, byTable, guests };
}

export function reservationDayTotals(reservations) {
  const totals = {},
    seen = new Set();
  for (const r of reservations || []) {
    if (r.id && seen.has(r.id)) continue;
    if (r.id) seen.add(r.id);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    const day = (totals[r.date] ??= { count: 0, guests: 0 });
    day.count++;
    day.guests += Number.isInteger(r.guests) && r.guests > 0 ? r.guests : 0;
  }
  return totals;
}
export function reservationMonthDays(month) {
  const [year, number] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year, number - 1, 1));
  const length = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return Array.from(
    { length: Math.ceil((first.getUTCDay() + length) / 7) * 7 },
    (_, i) => {
      const day = new Date(
        Date.UTC(year, number - 1, 1 - first.getUTCDay() + i),
      );
      return day.toISOString().slice(0, 10);
    },
  );
}
export function shiftReservationMonth(month, amount) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + amount, 1))
    .toISOString()
    .slice(0, 7);
}
