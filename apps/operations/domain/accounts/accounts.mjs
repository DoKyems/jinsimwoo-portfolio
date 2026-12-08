import {
  isManager,
  canViewEmployeePersonalInfo,
  isMaster,
  assignableRoles,
  publicUser,
  requireManager,
} from './access.mjs';
import { rosterUser, linkWorkforce } from '../attendance/workforce.mjs';

export function normalizePhone(value, optional = false) {
  const input = String(value ?? '').trim();
  if (!input && optional) return '';
  if (!/^[+\d\s().-]+$/.test(input)) throw Error('전화번호를 확인하세요.');
  let phone = input.replace(/[^\d]/g, '');
  if (input.startsWith('+82')) phone = '0' + phone.slice(2);
  else if (phone.startsWith('0082')) phone = '0' + phone.slice(4);
  if (!/^0\d{8,10}$/.test(phone)) throw Error('전화번호를 확인하세요.');
  return phone;
}
export const formatPhone = (value) =>
  String(value || '').replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3');
export const canEditAccount = (actor, target) =>
  isManager(actor) &&
  !!target &&
  (isMaster(actor) || ['newcomer', 'employee'].includes(target.role));
export const canResetAccount = (actor, target) =>
  canEditAccount(actor, target) && target.role !== 'owner' && !target.disabled;
export function accountRecord(actor, user) {
  return {
    ...publicUser(user),
    ...(canViewEmployeePersonalInfo(actor) ? { phone: user.phone || '' } : {}),
    disabled: !!user.disabled,
    createdAt: user.createdAt || null,
    updatedAt: user.updatedAt || 0,
    lastLoginAt: user.lastLoginAt || null,
    canEdit: canEditAccount(actor, user),
    canReset: canResetAccount(actor, user),
    assignableRoles: assignableRoles(actor, user),
    canDisable:
      canEditAccount(actor, user) &&
      actor.id !== user.id &&
      user.role !== 'owner',
  };
}
export function accountLog(store, actor, target, action, now = Date.now()) {
  store.accountAudit ??= [];
  store.accountAudit.unshift({
    id: crypto.randomUUID(),
    at: now,
    actorId: actor?.id || null,
    actorName: actor?.name || '전화번호 확인',
    userId: target.id,
    name: target.name,
    action,
  });
  store.accountAudit = store.accountAudit
    .filter((e) => e.at > now - 90 * 86400000)
    .slice(0, 300);
}
export function invalidateAccountSessions(store, userId) {
  const ids = new Set(
    store.subscriptions.filter((s) => s.userId === userId).map((s) => s.id),
  );
  store.sessions = store.sessions.filter((s) => s.userId !== userId);
  store.subscriptions = store.subscriptions.filter((s) => s.userId !== userId);
  store.outbox = store.outbox.filter((j) => !ids.has(j.subscriptionId));
}
export function uniquePhone(store, phone, exceptId) {
  if (phone && store.users.some((u) => u.id !== exceptId && u.phone === phone))
    throw Error('이미 등록된 전화번호입니다.');
}
export function updateAccount(store, actor, body, now = Date.now()) {
  requireManager(actor);
  const user = store.users.find((u) => u.id === body.userId);
  if (!canEditAccount(actor, user))
    throw Error('이 계정은 손CEO·개발자만 수정할 수 있습니다.');
  const fields = canViewEmployeePersonalInfo(actor) ? body : { ...body, phone: undefined };
  applyProfileUpdate(store, actor, user, fields, now);
}
export function updateOwnProfile(store, actor, body, now = Date.now()) {
  const user =
    actor && store.users.find((u) => u.id === actor.id && !u.disabled);
  if (!user) throw Error('다시 로그인하세요.');
  applyProfileUpdate(store, actor, user, body, now);
}
function applyProfileUpdate(store, actor, user, body, now) {
  if (body.updatedAt !== (user.updatedAt || 0))
    throw Error('다른 기기에서 수정했습니다. 계정을 다시 선택하세요.');
  const name = String(body.name ?? '')
      .normalize('NFKC')
      .trim(),
    phone = body.phone === undefined
      ? user.phone || ''
      : normalizePhone(body.phone, true);
  if (!name || name.length > 40 || /[\u0000-\u001f]/.test(name))
    throw Error('이름은 1~40자로 입력하세요.');
  if (store.users.some((u) => u.id !== user.id && u.name === name))
    throw Error('이미 등록된 이름입니다.');
  uniquePhone(store, phone, user.id);
  const employee = store.shift.employees.find(
    (e) => rosterUser(store.users, e)?.id === user.id,
  );
  if (
    store.shift.employees.some((e) => e.id !== employee?.id && e.name === name)
  )
    throw Error('출근 명단에 같은 이름이 있습니다.');
  const changes = [];
  if (user.name !== name) {
    linkWorkforce(store);
    changes.push('이름 변경');
    if (employee) employee.name = name;
    for (const removed of store.shift.removedEmployees || [])
      if (removed.userId === user.id) removed.name = name;
    user.name = name;
  }
  if ((user.phone || '') !== phone) {
    changes.push('전화번호 변경');
    user.phone = phone;
  }
  if (changes.length) {
    user.updatedAt = now;
    accountLog(store, actor, user, changes.join(' · '), now);
  }
}
export function setAccountDisabled(store, actor, body, now = Date.now()) {
  requireManager(actor);
  const user = store.users.find((u) => u.id === body.userId);
  if (
    !canEditAccount(actor, user) ||
    user.role === 'owner' ||
    user.id === actor.id
  )
    throw Error('이 계정의 사용 상태를 변경할 수 없습니다.');
  if (body.updatedAt !== (user.updatedAt || 0))
    throw Error('다른 기기에서 수정했습니다. 계정을 다시 선택하세요.');
  if (typeof body.disabled !== 'boolean')
    throw Error('사용 상태를 확인하세요.');
  if (
    body.disabled &&
    store.shift.employees.some(
      (e) =>
        rosterUser(store.users, e)?.id === user.id &&
        e.attendance === 'present',
    )
  )
    throw Error('출근 중인 직원은 퇴근 처리 후 계정을 비활성화하세요.');
  user.disabled = body.disabled;
  user.updatedAt = now;
  if (user.disabled) {
    user.managerInvited = false;
    invalidateAccountSessions(store, user.id);
  }
  accountLog(
    store,
    actor,
    user,
    user.disabled ? '계정 비활성화' : '계정 활성화',
    now,
  );
}
export function phoneRecoveryTarget(store, name, phone) {
  const normalizedName = String(name ?? '')
    .normalize('NFKC')
    .trim();
  let normalizedPhone;
  try {
    normalizedPhone = normalizePhone(phone);
  } catch {
    throw Error('이름과 등록된 전화번호를 확인하세요.');
  }
  const user = store.users.find(
    (u) =>
      u.name === normalizedName &&
      u.phone === normalizedPhone &&
      !u.disabled &&
      !isMaster(u),
  );
  if (!user) throw Error('이름과 등록된 전화번호를 확인하세요.');
  return user;
}
