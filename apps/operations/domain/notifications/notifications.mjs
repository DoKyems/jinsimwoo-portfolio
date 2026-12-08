import { assignmentId, assignedTable, eligible } from '../assignments/rotation.mjs';
import { requireManager, isStaff, isTablet } from '../accounts/access.mjs';
import { rosterUser } from '../attendance/workforce.mjs';
import { receivesReservationNotice } from './reservation-audience.mjs';
import { receivesDailyOperationsNotice } from './daily-operations-audience.mjs';
import { noticeIsFresh } from './notice-lifetime.mjs';
const presentManager = (s, user) =>
  user?.role === 'manager' &&
  !user.disabled &&
  eligible(s.shift).some(
    (employee) => rosterUser(s.users, employee)?.id === user.id,
  );
export const activeSubscriptions = (s, userId, now = Date.now()) =>
  s.subscriptions.filter(
    (sub) =>
      sub.userId === userId &&
      s.sessions.some(
        (session) =>
          session.userId === userId &&
          session.hash === sub.sessionHash &&
          session.expiresAt > now,
      ),
  );
export function staffRecipients(s, now = Date.now()) {
  return eligible(s.shift).flatMap((employee) => {
    const matched = rosterUser(s.users, employee);
    const user = matched && !matched.disabled ? matched : null;
    if (user && !isStaff(user)) return [];
    return [
      {
        employeeId: employee.id,
        name: employee.name,
        userId: user?.id || null,
        devices: user ? activeSubscriptions(s, user.id, now).length : 0,
        tableId: assignedTable(s.shift, employee.id),
      },
    ];
  });
}
export function relevantNotice(s, notice, userId, now = Date.now()) {
  const user = s.users.find((u) => u.id === userId);
  if (
    !user ||
    user.disabled ||
    isTablet(user) ||
    !notice.userIds.includes(userId)
  )
    return false;
  // Approval reminders from older app versions no longer apply.
  if (notice.kind === 'schedule-due') return false;
  if (notice.kind === 'reservation-manager')
    return receivesReservationNotice(s, user, now);
  if (notice.kind === 'rotation-manager')
    return (
      presentManager(s, user) &&
      (notice.assignmentId
        ? notice.assignmentId === assignmentId(s.shift) &&
          (notice.manual || notice.id === `manager:${s.shift.lastRotation?.id}`)
        : notice.id === `manager:${s.shift.lastRotation?.id}`)
    );
  if (notice.kind === 'staff-assignment')
    return (
      notice.assignmentId === assignmentId(s.shift) &&
      staffRecipients(s).some(
        (r) => r.employeeId === notice.employeeId && r.userId === userId,
      )
    );
  if (notice.kind === 'owner-activity')
    return user.role === 'owner' && notice.shiftId === s.shift.id;
  if (notice.kind === 'attendance-activity')
    return (
      notice.shiftId === s.shift.id &&
      receivesDailyOperationsNotice(s, user, now)
    );
  return notice.kind === 'test';
}
export function addNotice(s, notice, now = Date.now()) {
  s.notices ??= [];
  if (s.notices.some((n) => n.id === notice.id)) return false;
  s.notices.push(notice);
  s.notices = s.notices.filter((n) => n.at > now - 86400000).slice(-500);
  for (const userId of notice.userIds)
    for (const sub of activeSubscriptions(s, userId, now)) {
      s.outbox.push({
        id: `${notice.id}:${sub.id}`,
        noticeId: notice.id,
        subscriptionId: sub.id,
        at: notice.at,
        title: notice.title,
        body: notice.body,
        eventId: notice.id,
        kind: notice.kind,
        attempts: 0,
        leaseUntil: 0,
      });
    }
  s.outbox = s.outbox.filter((x) => noticeIsFresh(x, now)).slice(-500);
  return true;
}
export function enqueueRotation(s, rotation, now = Date.now()) {
  if (now - rotation.at > 120000) return;
  // After replaying overdue rounds, only the final assignment is actionable.
  if (!rotation.manual && rotation.id !== s.shift.lastRotation?.id) return;
  const location = (assignments, id) => {
    const entry = Object.entries(assignments || {}).find(([, ids]) =>
      ids.includes(id),
    );
    return entry ? Number(entry[0]) : null;
  };
  const label = (table) => (table === null ? '대기' : `${table}번`);
  const changes =
    rotation.changes ||
    eligible(s.shift).flatMap((employee) => {
      const from = location(rotation.before, employee.id);
      const to = location(rotation.after, employee.id);
      return from === to
        ? []
        : [{ employeeId: employee.id, name: employee.name, from, to }];
    });
  const summary = changes
    .map(
      (change) => `${change.name} ${label(change.from)} → ${label(change.to)}`,
    )
    .join(' · ');
  const tableSummary = (rotation.tableChanges || [])
    .map(
      (t) =>
        `${t.tableId}번 ${t.active ? '활성 · ' + t.capacity + '명' : '비활성'}`,
    )
    .join(' · ');
  const combined = [summary, tableSummary].filter(Boolean).join(' · ');
  const body = combined
    ? Array.from(combined).slice(0, 500).join('') +
      (Array.from(combined).length > 500
        ? '… 전체 내역은 앱에서 확인하세요.'
        : '')
    : '배정 변경 없음. 현재 배정을 유지합니다.';
  return addNotice(
    s,
    {
      id: `manager:${rotation.id}`,
      kind: 'rotation-manager',
      assignmentId: assignmentId(s.shift),
      manual: !!rotation.manual,
      changes,
      tableChanges: rotation.tableChanges || [],
      at: rotation.at,
      userIds: s.users.filter((u) => presentManager(s, u)).map((u) => u.id),
      title: '진심우 · 전체 교체 알림',
      body,
    },
    now,
  );
}
export const managerRecipients = (s) =>
  s.users
    .filter((u) => presentManager(s, u))
    .map((u) => ({ id: u.id, name: u.name }));
export function notifyStaff(
  s,
  actor,
  employeeIds,
  expectedAssignment,
  now = Date.now(),
) {
  requireManager(actor);
  if (expectedAssignment !== assignmentId(s.shift))
    throw Error('배정이 변경됐습니다. 최신 배정표를 확인해 주세요.');
  if (
    !Array.isArray(employeeIds) ||
    !employeeIds.length ||
    employeeIds.length > 100 ||
    employeeIds.some((id) => typeof id !== 'string')
  )
    throw Error('알림을 받을 출근 직원을 선택해 주세요.');
  const recipients = staffRecipients(s, now),
    selected = [...new Set(employeeIds)].map((id) =>
      recipients.find((r) => r.employeeId === id),
    );
  if (selected.some((r) => !r?.userId))
    throw Error('출근 상태와 직원 가입 여부를 확인해 주세요.');
  let sent = 0,
    devices = 0;
  for (const recipient of selected) {
    const body =
      recipient.tableId === null
        ? '대기 테이블로 이동하세요.'
        : `${recipient.tableId}번 테이블로 이동하세요.`;
    if (
      addNotice(
        s,
        {
          id: `staff:${expectedAssignment}:${recipient.employeeId}`,
          kind: 'staff-assignment',
          at: now,
          assignmentId: expectedAssignment,
          employeeId: recipient.employeeId,
          userIds: [recipient.userId],
          senderId: actor.id,
          title: '진심우 · 배정 안내',
          body,
        },
        now,
      )
    ) {
      sent++;
      devices += recipient.devices;
    }
  }
  return { sent, devices, skipped: selected.length - sent };
}
