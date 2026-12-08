export const roleLabels = {
  newcomer: '신입',
  employee: '직원',
  manager: '관리자',
  male_staff: '남직원',
  tablet: '태블릿',
  developer: '개발자',
  owner: '손CEO',
};
export const isMaster = (user) =>
  !user?.disabled && ['owner', 'developer'].includes(user?.role);
export const canViewEmployeePersonalInfo = (user) =>
  user?.role === 'owner' && !user.disabled;
export const isStaff = (user) =>
  !user?.disabled && ['newcomer', 'employee'].includes(user?.role);
export const isManager = (user) =>
  isMaster(user) ||
  (!user?.disabled && ['manager', 'male_staff'].includes(user?.role));
export const isTablet = (user) => !user?.disabled && user?.role === 'tablet';
export const canViewReservations = (user) => isManager(user) || isTablet(user);
export function requireAccountAction(user, type) {
  if (isTablet(user) && type !== 'logout')
    throw Error('태블릿 등급은 예약 현황만 조회할 수 있습니다.');
}
// Role eligibility is independent of account activation, so retained attendance
// can still show disabled staff while support roles never enter the workforce.
export const isWorkforceMember = (person) =>
  !!person &&
  ['newcomer', 'employee', 'manager'].includes(person.role || 'employee');
export const isMaleStaff = (person) =>
  person?.role === 'male_staff' ||
  (person?.role === 'developer' &&
    Array.isArray(person.additionalRoles) &&
    person.additionalRoles.includes('male_staff'));
export const userRoleLabel = (person) =>
  (roleLabels[person?.role] || '') +
  (person?.role !== 'male_staff' && isMaleStaff(person) ? ' · 남직원' : '');
export const isCalendarMember = (person) =>
  isWorkforceMember(person) || isMaleStaff(person);
export const calendarMemberOrder = (a, b) =>
  Number(isMaleStaff(b)) - Number(isMaleStaff(a));
export function requireManager(user) {
  if (!isManager(user)) throw Error('관리자 이상만 변경할 수 있습니다.');
}
export function requireOwner(user) {
  if (!isMaster(user)) throw Error('손CEO·개발자만 변경할 수 있습니다.');
}
export function assignableRoles(actor, target) {
  if (
    !isManager(actor) ||
    !target ||
    target.disabled ||
    target.role === 'owner' ||
    target.id === actor.id
  )
    return [];
  if (isMaster(actor))
    return [
      'newcomer',
      'employee',
      'manager',
      'male_staff',
      'tablet',
      'developer',
    ];
  return isStaff(target) ? ['newcomer', 'employee'] : [];
}
export function setRole(actor, target, role) {
  if (!assignableRoles(actor, target).includes(role))
    throw Error('이 등급을 지정할 권한이 없습니다.');
  target.role = role;
  if (role !== 'developer') delete target.additionalRoles;
  delete target.managerInvited;
}
export function activateManager() {
  throw Error('관리자 코드 기능이 종료되었습니다. 앱을 새로고침하세요.');
}
export function appoint(actor, target) {
  setRole(actor, target, 'manager');
}
export function revoke(actor, target) {
  setRole(actor, target, 'employee');
}
export const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  role: user.role,
  ...(user.role === 'developer' && isMaleStaff(user)
    ? { additionalRoles: ['male_staff'] }
    : {}),
});
