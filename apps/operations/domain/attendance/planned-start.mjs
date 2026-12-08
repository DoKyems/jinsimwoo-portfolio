import { isMaleStaff } from '../accounts/access.mjs';

export const DEFAULT_START = '18:00';
export const MALE_DEFAULT_START = '16:30';
export const defaultPlannedStart = (person) =>
  isMaleStaff(person) ? MALE_DEFAULT_START : DEFAULT_START;

export function validPlannedStart(value = DEFAULT_START) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
    throw Error('예정 출근시간을 확인하세요.');
  return value;
}

export function plannedStartLabel(value, person) {
  const defaultStart = defaultPlannedStart(person);
  if (value === undefined || value === defaultStart) return '';
  const [hour, minute] = validPlannedStart(value).split(':');
  return `${Number(hour) % 12 || 12}${minute}`;
}
