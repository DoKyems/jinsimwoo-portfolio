import { ensureReservationLinks } from '@/domain/reservations/reservation-details.mjs';
import { noticeIsFresh } from '@/domain/notifications/notice-lifetime.mjs';
import { tabletView } from '@/domain/platform/tablet-view.mjs';
import {
  saveCalendarDay,
  setRosterPlannedStart,
  calendarSnapshot,
  syncWorkCalendar,
} from '@/domain/calendar/work-calendar.mjs';
import { workdayDate } from '@/domain/assignments/rotation.mjs';
import {
  addScheduleColumn,
  editScheduleTime,
  removeScheduleColumn,
  setScheduleCell,
  assignCheckedInEmployee,
  scheduleSnapshot,
  assignmentWarnings,
} from '@/domain/assignments/manual-schedule.mjs';
import { syncAutomaticSchedule } from '@/domain/notifications/schedule-notifications.mjs';
import {
  customerMessageSnapshot,
  configureRequestedReminders,
  saveMessageConfig,
  retryCustomerReminder,
  queueManualReservationMessage,
} from '@/domain/customers/customer-reminders.mjs';
import { smsConnected } from '@/integrations/sms/sms-provider.mjs';
import {
  saveReservation,
  removeReservation,
  reservationSnapshot,
} from '@/domain/reservations/reservations.mjs';
import * as rotation from '@/domain/assignments/rotation.mjs';
import {
  isManager,
  isTablet,
  requireAccountAction,
  requireManager,
  requireOwner,
  appoint,
  revoke,
  activateManager,
  publicUser,
  setRole,
  roleLabels,
} from '@/domain/accounts/access.mjs';
import {
  cleanName,
  cleanPassword,
  digest,
  equal,
  passwordHash,
  secret,
  verifyPassword,
  requirePhoneChangePassword,
} from './security';
import { runtime, type Store } from './store';
import { archiveWorkShift } from '@/domain/attendance/payroll-attendance.mjs';
import { validSubscription } from '../integrations/push/web-push';
import {
  addNotice,
  notifyStaff,
  staffRecipients,
  relevantNotice,
  activeSubscriptions,
} from '@/domain/notifications/notifications.mjs';
import { assignmentId } from '@/domain/assignments/rotation.mjs';
import { personalView } from '@/domain/assignments/personal-view.mjs';
import {
  describeChange,
  notificationDraft,
  notifyChange,
  notifyOwnerActivity,
  notifyAttendanceActivity,
} from '@/domain/notifications/change-notifications.mjs';
import { sessionExpiry } from '@/domain/accounts/sessions.mjs';
import {
  addRosterUsers,
  markAttendance,
  ownAttendance,
  punchOwnAttendance,
  removeRosterEmployee,
  linkWorkforce,
} from '@/domain/attendance/workforce.mjs';
import {
  finishShift,
  resetShift,
  hasShiftRecords,
  shiftActions,
  advanceWorkday,
} from '@/domain/attendance/workday.mjs';
import {
  normalizePhone,
  uniquePhone,
  accountRecord,
  accountLog,
  updateAccount,
  updateOwnProfile,
  setAccountDisabled,
  canResetAccount,
  invalidateAccountSessions,
} from '@/domain/accounts/accounts.mjs';
const { newShift, recordTime, setTable, businessDate } =
  rotation as any;
export function sessionUser(s: Store, token: string | null) {
  if (!token) return null;
  const tokenHash = digest(token),
    now = Date.now();
  const session = s.sessions.find(
    (x) => x.hash === tokenHash && x.expiresAt > now,
  );
  return session
    ? s.users.find((u) => u.id === session.userId && !u.disabled) || null
    : null;
}
export function tick(s: Store, now = Date.now()) {
  ensureReservationLinks(s);
  configureRequestedReminders(s, smsConnected(runtime()), now);
  advanceWorkday(s, now);
  syncWorkCalendar(s, now);
  return syncAutomaticSchedule(s, now);
}
export function snapshot(s: Store, user: any, token: string | null = null) {
  const manager = isManager(user),
    now = Date.now();
  const tokenHash = token ? digest(token) : null;
  const view = manager ? { shift: s.shift } : personalView(s, user, null);
  const session = token
    ? s.sessions.find(
        (x) =>
          x.hash === tokenHash && x.userId === user.id && x.expiresAt > now,
      )
    : null;
  if (isTablet(user))
    return {
      ...tabletView(s, user, now),
      session: session
        ? {
            autoLogin: session.remember !== false,
            expiresAt: session.expiresAt,
          }
        : null,
    };
  return {
    user: {
      ...publicUser(user),
      ...(user.role === 'owner' ? { phone: user.phone || '' } : {}),
      updatedAt: user.updatedAt || 0,
    },
    session: session
      ? { autoLogin: session.remember !== false, expiresAt: session.expiresAt }
      : null,
    ...view,
    myAttendance: ownAttendance(s, user),
    schedule: scheduleSnapshot(s, user, now),
    reservations: reservationSnapshot(s, user),
    customerMessages: manager
      ? customerMessageSnapshot(s, smsConnected(runtime()), now)
      : undefined,
    workCalendar: calendarSnapshot(s, user, 'all'),
    workDate: workdayDate(now),
    latestChange: manager ? notificationDraft(s) : undefined,
    assignmentWarnings: manager ? assignmentWarnings(s.shift) : [],
    users: manager ? s.users.map((u) => accountRecord(user, u)) : [],
    accountAudit: manager ? s.accountAudit.slice(0, 50) : [],
    now,
    schedulerHealthy: s.schedulerSeenAt > now - 45000,
    schedulerSeenAt: s.schedulerSeenAt,
    pushConfigured: !!runtime().VAPID_PUBLIC_KEY,
    vapidPublicKey: runtime().VAPID_PUBLIC_KEY || null,
    assignmentId: assignmentId(s.shift),
    notifyRecipients: manager ? staffRecipients(s) : [],
    sentEmployeeIds: manager
      ? s.notices
          .filter(
            (n) =>
              n.kind === 'staff-assignment' &&
              n.assignmentId === assignmentId(s.shift),
          )
          .map((n) => n.employeeId)
      : [],
    notifications: s.notices
      .filter(
        (n) => noticeIsFresh(n, now) && relevantNotice(s, n, user.id, now),
      )
      .map((n) => ({
        id: n.id,
        kind: n.kind,
        at: n.at,
        title: n.title,
        body: n.body,
        ...(n.kind === 'rotation-manager' && user.role === 'manager'
          ? { changes: n.changes || [], tableChanges: n.tableChanges || [] }
          : {}),
      })),
    subscriptionEndpoints: activeSubscriptions(s, user.id).map(
      (sub: any) => sub.data.endpoint,
    ),
    pushError: manager ? s.pushError : null,
  };
}
function createSession(s: Store, userId: string, remember: boolean) {
  const token = secret();
  s.sessions = s.sessions.filter((x) => x.expiresAt > Date.now());
  if (s.sessions.length > 500) s.sessions.splice(0, s.sessions.length - 500);
  s.sessions.push({
    hash: digest(token),
    userId,
    remember,
    expiresAt: sessionExpiry(remember),
  });
  return token;
}
export async function action(
  s: Store,
  token: string | null,
  body: any,
  enrollment?: { userId: string; envelope: any },
) {
  const initialSchedule = tick(s);
  const beforeShift = structuredClone(s.shift);
  const type = body.type,
    e = runtime();
  if (
    shiftActions.includes(type) &&
    (body.type.startsWith('schedule-') || body.shiftId !== undefined) &&
    body.shiftId !== s.shift.id
  )
    throw Error('근무가 변경됐습니다. 최신 화면에서 다시 확인하세요.');
  let user = sessionUser(s, token);
  let issued: string | null = null;
  const tokenHash = digest(token || '');
  let remember =
    s.sessions.find((x) => x.hash === tokenHash)?.remember !== false;
  if (['setup', 'join', 'login'].includes(type)) {
    if (body.autoLogin !== undefined && typeof body.autoLogin !== 'boolean')
      throw Error('자동 로그인 설정을 확인하세요.');
    remember = body.autoLogin !== false;
  }
  let notificationResult: any = null;
  let scheduleApplied = initialSchedule.applied;
  if (type === 'setup') {
    if (s.users.length)
      throw new Error('매장이 이미 등록되어 있어요. 로그인해 주세요.');
    if (
      !e.BOOTSTRAP_SECRET ||
      !equal(String(body.setupKey || ''), e.BOOTSTRAP_SECRET)
    )
      throw new Error('손CEO 전용 시작 링크로 접속해 주세요.');
    const name = cleanName(body.name),
      password = cleanPassword(body.password),
      phone = normalizePhone(body.phone),
      invitation = String(body.inviteCode || '').trim();
    if (invitation.length < 8 || invitation.length > 64)
      throw new Error('직원 초대 코드는 8~64자로 정해 주세요.');
    user = {
      id: crypto.randomUUID(),
      name,
      role: 'owner',
      phone,
      createdAt: Date.now(),
      passwordHash: passwordHash(password),
    };
    s.users.push(user);
    s.inviteHash = passwordHash(invitation);
    issued = createSession(s, user.id, remember);
  } else if (type === 'login') {
    const name = cleanName(body.name),
      password = String(body.password || '');
    if (password.length > 128) throw new Error('로그인 정보를 확인해 주세요.');
    user = s.users.find((u) => u.name === name);
    if (!user || user.disabled || !verifyPassword(password, user.passwordHash))
      throw new Error('이름 또는 비밀번호가 일치하지 않아요.');
    user.lastLoginAt = Date.now();
    issued = createSession(s, user.id, remember);
  } else if (type === 'join') {
    if (!enrollment)
      throw Error('직원 가입 화면에서 필수 정보와 서류를 제출하세요.');
    if (!s.users.length) throw new Error('손CEO가 먼저 매장을 등록해야 해요.');
    if (s.users.length >= 100)
      throw new Error('등록 가능한 계정 수를 초과했어요.');
    if (
      !verifyPassword(String(body.inviteCode || '').slice(0, 128), s.inviteHash)
    )
      throw new Error('직원 초대 코드가 일치하지 않아요.');
    const name = cleanName(body.name),
      password = cleanPassword(body.password),
      phone = normalizePhone(body.phone);
    uniquePhone(s, phone, undefined);
    if (s.users.some((u) => u.name === name))
      throw new Error(
        '같은 이름의 계정이 있어요. 구분할 수 있는 이름을 사용해 주세요.',
      );
    user = {
      id: enrollment.userId,
      name,
      role: 'newcomer',
      phone,
      createdAt: Date.now(),
      passwordHash: passwordHash(password),
    };
    s.users.push(user);
    s.employmentProfiles ??= {};
    s.employmentProfiles[user.id] = enrollment.envelope;
    accountLog(s, user, user, '가입');
    linkWorkforce(s);
    issued = createSession(s, user.id, remember);
  } else if (type === 'recover-by-phone') {
    throw Error(
      '비밀번호 재설정은 관리자에게 요청하세요. 관리자 계정은 손CEO·개발자가 재설정합니다.',
    );
  } else {
    if (!user) throw new Error('로그인이 필요해요.');
    requireAccountAction(user, type);
    if (type === 'logout') {
      const loggedOutHash = tokenHash;
      s.subscriptions = s.subscriptions.filter(
        (x) => x.sessionHash !== loggedOutHash,
      );
      s.sessions = s.sessions.filter((x) => x.hash !== tokenHash);
      return { loggedOut: true };
    }
    if (type === 'session-preference') {
      if (typeof body.autoLogin !== 'boolean')
        throw Error('자동 로그인 설정을 확인하세요.');
      const session = s.sessions.find(
        (x) => x.hash === tokenHash && x.userId === user.id,
      );
      if (!session) throw Error('다시 로그인하세요.');
      remember = body.autoLogin;
      session.remember = remember;
      session.expiresAt = sessionExpiry(remember);
      issued = token;
    } else if (type === 'self-attendance') {
      const employee = punchOwnAttendance(s, user, body);
      if (
        employee.attendance === 'present' &&
        s.shift.employees.includes(employee)
      ) {
        assignCheckedInEmployee(s.shift, user, employee.id);
      }
      if (body.command === 'in') notifyAttendanceActivity(s, employee);
    } else if (type === 'activate-manager') {
      activateManager();
    } else if (type === 'password') {
      if (!verifyPassword(String(body.current || ''), user.passwordHash))
        throw new Error('현재 비밀번호를 확인해 주세요.');
      user.passwordHash = passwordHash(cleanPassword(body.password));
      user.updatedAt = Date.now();
      invalidateAccountSessions(s, user.id);
      accountLog(s, user, user, '비밀번호 변경');
      issued = createSession(s, user.id, remember);
    } else if (type === 'my-profile') {
      if (body.phone !== undefined)
        requirePhoneChangePassword(user, normalizePhone(body.phone, true), body.password);
      updateOwnProfile(s, user, body);
    } else if (type === 'my-phone') {
      if (!verifyPassword(String(body.password || ''), user.passwordHash))
        throw Error('현재 비밀번호를 확인하세요.');
      const phone = normalizePhone(body.phone);
      uniquePhone(s, phone, user.id);
      user.phone = phone;
      user.updatedAt = Date.now();
      accountLog(s, user, user, '전화번호 변경');
    } else if (type === 'subscribe') {
      const data = validSubscription(body.subscription);
      s.subscriptions = s.subscriptions.filter(
        (x) => x.data.endpoint !== data.endpoint,
      );
      if (s.subscriptions.length >= 100)
        throw Error('알림 기기 등록 한도를 초과했습니다.');
      s.subscriptions.push({
        id: crypto.randomUUID(),
        userId: user.id,
        sessionHash: tokenHash,
        data,
      });
    } else if (type === 'unsubscribe') {
      s.subscriptions = s.subscriptions.filter(
        (x) => !(x.userId === user.id && x.data.endpoint === body.endpoint),
      );
    } else if (type === 'test-push') {
      if (!activeSubscriptions(s, user.id).length)
        throw Error('이 기기에서 알림 받기를 먼저 켜 주세요.');
      addNotice(s, {
        id: crypto.randomUUID(),
        kind: 'test',
        at: Date.now(),
        userIds: [user.id],
        title: '진심우 · 알림 테스트',
        body: '알림 수신 테스트입니다.',
      });
    } else {
      requireManager(user);
      if (type === 'calendar-save') {
        saveCalendarDay(s, user, body);
      } else if (type === 'update-account') {
        updateAccount(s, user, body);
      } else if (type === 'set-role') {
        const target = s.users.find((u) => u.id === body.userId);
        if (!target || body.updatedAt !== (target.updatedAt || 0))
          throw Error('계정이 변경됐습니다. 다시 선택하세요.');
        setRole(user, target, body.role);
        target.updatedAt = Date.now();
        accountLog(
          s,
          user,
          target,
          `${roleLabels[body.role as keyof typeof roleLabels]} 지정`,
        );
        linkWorkforce(s);
        s.shift.assignmentRevision = (s.shift.assignmentRevision || 0) + 1;
        s.shift.plannedRounds = {};
      } else if (type === 'roster-role') {
        const employee = s.shift.employees.find(
          (e: any) => e.id === body.id && !e.userId,
        );
        if (!employee || !['newcomer', 'employee'].includes(body.role))
          throw Error('미가입 직원의 등급을 확인하세요.');
        employee.role = body.role;
        s.shift.assignmentRevision = (s.shift.assignmentRevision || 0) + 1;
        s.shift.plannedRounds = {};
      } else if (type === 'account-status') {
        setAccountDisabled(s, user, body);
      } else if (type === 'notify-staff') {
        notificationResult = notifyStaff(
          s,
          user,
          body.employeeIds,
          body.assignmentId,
        );
      } else if (type === 'notify-change') {
        notificationResult = notifyChange(s, user, body);
      } else if (type === 'reservation-save') {
        saveReservation(s, user, body);
      } else if (type === 'reservation-remove') {
        removeReservation(s, user, body);
      } else if (type === 'customer-message-settings') {
        saveMessageConfig(s, user, body, smsConnected(runtime()));
      } else if (type === 'customer-message-retry') {
        retryCustomerReminder(s, user, body);
      } else if (type === 'reservation-message-send') {
        queueManualReservationMessage(s, user, body, smsConnected(runtime()));
      } else if (type === 'schedule-add') {
        addScheduleColumn(s.shift, user, body);
      } else if (type === 'schedule-time') {
        editScheduleTime(s.shift, user, body);
      } else if (type === 'schedule-remove') {
        removeScheduleColumn(s.shift, user, body);
      } else if (type === 'schedule-cell') {
        setScheduleCell(s.shift, user, body);
      } else if (type === 'schedule-apply') {
        throw Error(
          '배정은 지정 시간에 자동 반영됩니다. 앱을 다시 열어 주세요.',
        );
      } else if (
        ['rotate', 'start', 'pause', 'stop', 'interval', 'move'].includes(
          type,
        ) ||
        body.targetRound != null
      ) {
        throw Error(
          '배정 방식이 변경됐습니다. 앱을 새로고침하고 배정표에서 시간을 추가하세요.',
        );
      } else if (type === 'roster-users') {
        addRosterUsers(
          s,
          user,
          body.userIds,
          body.shiftId,
          Date.now(),
          body.plannedStart,
        );
      } else if (type === 'planned-start') {
        setRosterPlannedStart(s, user, body);
      } else if (type === 'roster') {
        if (!Array.isArray(body.names) || body.names.length > 100)
          throw new Error('명단은 최대 100명까지 등록할 수 있어요.');
        for (const value of body.names) {
          const name = cleanName(value);
          const account = s.users.find((u) => u.name === name);
          if (account) {
            addRosterUsers(s, user, [account.id], s.shift.id);
          } else if (!s.shift.employees.some((x: any) => x.name === name)) {
            const previous = (s.shift.removedEmployees || []).find(
              (x: any) => !x.userId && x.name === name,
            );
            s.shift.employees.push(
              previous
                ? { ...previous, attendance: 'pending' }
                : {
                    id: crypto.randomUUID(),
                    name,
                    role: body.role === 'employee' ? 'employee' : 'newcomer',
                    attendance: 'pending',
                    fixedTable: null,
                    blockedTables: [],
                  },
            );
            if (previous)
              s.shift.removedEmployees = s.shift.removedEmployees.filter(
                (x: any) => x.id !== previous.id,
              );
          }
        }
        if (s.shift.employees.length > 100)
          throw new Error('명단은 최대 100명까지 등록할 수 있어요.');
        linkWorkforce(s);
      } else if (type === 'attendance') {
        const target = s.shift.employees.find((e: any) => e.id === body.id);
        if (body.revision !== undefined && body.revision !== (target?.punchRevision || 0))
          throw Error('근무 상태가 바뀌었습니다. 다시 확인하세요.');
        const previous = target?.attendance;
        markAttendance(s, user, body.id, body.attendance);
        if (body.attendance === 'present' && previous !== 'present') {
          assignCheckedInEmployee(s.shift, user, body.id);
          const employee = s.shift.employees.find((e: any) => e.id === body.id);
          notifyAttendanceActivity(s, employee);
        }
      } else if (type === 'remove-employee') {
        removeRosterEmployee(s, user, body.id);
      } else if (type === 'table') {
        recordTime(s.shift, Date.now());
        setTable(s.shift, Number(body.id), {
          active: !!body.active,
          capacity:
            body.capacity === undefined
              ? s.shift.tables.find((t: any) => t.id === Number(body.id))
                  ?.capacity
              : Number(body.capacity),
        });
        s.shift.assignmentRevision = (s.shift.assignmentRevision || 0) + 1;
      } else if (type === 'finish-shift') {
        finishShift(s, user, body.shiftId);
      } else if (type === 'new-day') {
        requireOwner(user);
        if (s.shift.running)
          throw new Error('운영을 종료한 뒤 새 근무를 시작해 주세요.');
        archiveWorkShift(s, s.shift);
        s.shift = newShift();
        s.outbox = [];
      } else if (type === 'appoint' || type === 'revoke') {
        requireOwner(user);
        const target = s.users.find((u) => u.id === body.userId);
        if (!target) throw new Error('계정을 찾을 수 없어요.');
        if (type === 'appoint') appoint(user, target);
        else {
          revoke(user, target);
          // Keep the device available for staff messages. Delivery rechecks role.
        }
        target.updatedAt = Date.now();
        accountLog(
          s,
          user,
          target,
          type === 'appoint' ? '관리자 임명' : '관리자 해제',
        );
        linkWorkforce(s);
        s.shift.assignmentRevision = (s.shift.assignmentRevision || 0) + 1;
        s.shift.plannedRounds = {};
      } else if (type === 'reset-password') {
        const target = s.users.find((u) => u.id === body.userId);
        if (!canResetAccount(user, target))
          throw new Error('이 계정의 비밀번호를 재설정할 권한이 없습니다.');
        target.passwordHash = passwordHash(cleanPassword(body.password));
        target.updatedAt = Date.now();
        invalidateAccountSessions(s, target.id);
        accountLog(s, user, target, '비밀번호 재설정');
      } else if (type === 'codes') {
        requireOwner(user);
        const code = String(body.code || '').trim();
        if (code.length < 8 || code.length > 64)
          throw new Error('코드는 8~64자로 설정해 주세요.');
        if (body.kind === 'invite') s.inviteHash = passwordHash(code);
        else throw new Error('코드 종류를 확인해 주세요.');
      } else throw new Error('지원하지 않는 요청이에요.');
    }
  }
  let notificationPrompt = null;
  if (
    beforeShift.id === s.shift.id &&
    ['table', 'attendance', 'schedule-cell'].includes(type)
  ) {
    const changed = describeChange(s, beforeShift, type);
    if (changed) {
      notificationPrompt = notificationDraft(s, changed);
      for (const table of changed.tableChanges)
        if (
          table.active &&
          !beforeShift.tables.find((t: any) => t.id === table.tableId)?.active
        )
          notifyOwnerActivity(
            s,
            `${table.tableId}번 테이블 활성화 · ${table.capacity}명`,
          );
    }
  }
  const afterSchedule = syncAutomaticSchedule(s);
  scheduleApplied ||= afterSchedule.applied;
  if (
    isManager(user) &&
    (afterSchedule.applied || (scheduleApplied && !notificationPrompt))
  )
    notificationPrompt = notificationDraft(s);
  return {
    ...snapshot(s, user, issued || token),
    issued,
    notificationResult,
    notificationPrompt,
    scheduleApplied,
  };
}
