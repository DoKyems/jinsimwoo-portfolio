import { activeSubscriptions } from './notifications.mjs';
import { receivesReservationNotice } from './reservation-audience.mjs';

// Operational counts only: no names, phones, endpoints, keys or session hashes.
export function pushHealth(store, now = Date.now()) {
  const recipients = store.users.filter((user) =>
    receivesReservationNotice(store, user, now),
  );
  const roles = [...new Set(recipients.map((user) => user.role))].map(
    (role) => {
      const users = recipients.filter((user) => user.role === role);
      return {
        role,
        accounts: users.length,
        withRegisteredDevice: users.filter((user) =>
          store.subscriptions.some((sub) => sub.userId === user.id),
        ).length,
        withActiveDevice: users.filter(
          (user) => activeSubscriptions(store, user.id, now).length,
        ).length,
        registeredDevices: store.subscriptions.filter((sub) =>
          users.some((user) => user.id === sub.userId),
        ).length,
        activeDevices: users.reduce(
          (count, user) =>
            count + activeSubscriptions(store, user.id, now).length,
          0,
        ),
      };
    },
  );
  const notices = store.notices
    .filter((notice) => notice.kind === 'reservation-manager')
    .slice(-10);
  return {
    now,
    schedulerSeenAt: store.schedulerSeenAt,
    pushError: store.pushError,
    recentDeliveries: (store.pushDeliveries || []).slice(-40).map((entry) => ({
      at: entry.at,
      kind: entry.kind,
      role: entry.role,
      status: entry.status,
      httpStatus: entry.httpStatus,
      attempt: entry.attempt,
    })),
    roles,
    recentReservationNotices: notices.map((notice) => ({
      at: notice.at,
      recipients: notice.userIds.length,
    })),
    queued: store.outbox.map((job) => ({
      kind: job.kind,
      at: job.at,
      attempts: job.attempts,
      leaseUntil: job.leaseUntil,
    })),
  };
}
