import { migrateReservationNoticeIds } from '@/domain/notifications/reservation-notifications.mjs';
import { migrateManualSchedule } from '@/domain/assignments/manual-schedule.mjs';
import { env } from 'cloudflare:workers';
import { newShift, normalizeShift } from '@/domain/assignments/rotation.mjs';
import { linkWorkforce } from '@/domain/attendance/workforce.mjs';
import { migrateRoles } from '@/domain/storage/store-migrations.mjs';
import { workdayCutoff } from '@/domain/attendance/workday.mjs';
import { transactStore } from '@/domain/storage/store-transactions.mjs';
import {
  screenStoreQuery,
  officeStoreQuery,
} from '@/domain/storage/store-projection.mjs';
export const runtime = () => env as unknown as Record<string, any>;
export type Store = {
  users: any[];
  employmentProfiles?: Record<string, any>;
  employmentCleanup?: string[];
  sessions: any[];
  shift: any;
  archives: any[];
  reservations: any[];
  customers?: any[];
  customerImports?: any[];
  customerImportIssues?: any[];
  customerMessages?: any;
  customerBroadcasts?: any;
  workCalendar?: any;
  subscriptions: any[];
  outbox: any[];
  notices: any[];
  accountAudit: any[];
  adminHash: string;
  inviteHash: string;
  schedulerSeenAt: number;
  pushError: string | null;
  pushDeliveries?: any[];
  migrations?: Record<string, boolean>;
};
export const emptyStore = (): Store => ({
  users: [],
  sessions: [],
  shift: newShift(),
  archives: [],
  reservations: [],
  subscriptions: [],
  outbox: [],
  notices: [],
  accountAudit: [],
  adminHash: '',
  inviteHash: '',
  schedulerSeenAt: 0,
  pushError: null,
});
export async function readStore() {
  const db = runtime().DB as D1Database;
  const row = await db
    .prepare('SELECT revision, payload FROM store WHERE id = ?')
    .bind('main')
    .first<{ revision: number; payload: string }>();
  return prepareStore(row);
}
// Read-only screen projection. Mutations always read the complete document via
// readStore, so omitted customer/history data cannot be lost in a CAS write.
export async function readScreenStore(screen: 'crew' | 'office' = 'crew') {
  const db = runtime().DB as D1Database;
  const row = await db
    .prepare(screen === 'office' ? officeStoreQuery : screenStoreQuery)
    .bind('main')
    .first<{ revision: number; payload: string }>();
  return prepareStore(row);
}
function prepareStore(row: { revision: number; payload: string } | null) {
  const value = row ? (JSON.parse(row.payload) as Store) : emptyStore();
  value.archives ??= [];
  value.notices ??= [];
  migrateReservationNoticeIds(value);
  value.reservations ??= [];
  value.workCalendar ??= { days: {}, closedDates: {} };
  value.accountAudit ??= [];
  migrateRoles(value);
  const migrationAt = workdayCutoff(value.shift);
  normalizeShift(value.shift, migrationAt);
  migrateManualSchedule(value, migrationAt);
  linkWorkforce(value, Math.min(Date.now(), migrationAt));
  return {
    revision: row?.revision ?? -1,
    value,
    persisted: row?.payload,
  };
}
export async function changeStore<T>(
  mutate: (s: Store) => T | Promise<T>,
  audit?: { actorId: string; userId: string; action: string },
): Promise<{ result: T; value: Store; revision: number }> {
  const db = runtime().DB as D1Database;
  return transactStore(
    readStore,
    async (revision: number, serialized: string) => {
      const write =
        revision < 0
          ? db
              .prepare(
                'INSERT OR IGNORE INTO store (id, revision, payload) VALUES (?, 0, ?)',
              )
              .bind('main', serialized)
          : db
              .prepare(
                'UPDATE store SET revision = revision + 1, payload = ? WHERE id = ? AND revision = ?',
              )
              .bind(serialized, 'main', revision);
      if (!audit) return (await write.run()).meta.changes === 1;
      // D1 batches are atomic. The audit and the CAS use the same starting revision.
      const auditWrite = db.prepare(
        'INSERT INTO employee_access_events (id, actor_id, user_id, action, at) SELECT ?, ?, ?, ?, ? WHERE COALESCE((SELECT revision FROM store WHERE id = ?), -1) = ?'
      ).bind(crypto.randomUUID(), audit.actorId, audit.userId, audit.action, Date.now(), 'main', revision);
      const [, saved] = await db.batch([auditWrite, write]);
      return saved.meta.changes === 1;
    },
    mutate,
  );
}
export async function rateLimit(key: string, maximum = 15) {
  const db = runtime().DB as D1Database,
    now = Date.now(),
    window = Math.floor(now / 600000),
    id = `${window}:${key}`;
  const row = await db
    .prepare(
      'INSERT INTO request_limits (id, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(id) DO UPDATE SET count = count + 1 RETURNING count',
    )
    .bind(id, now + 600000)
    .first<{ count: number }>();
  if ((row?.count || 0) > maximum)
    throw new Error('시도가 너무 많아요. 10분 후 다시 시도해 주세요.');
  await db
    .prepare('DELETE FROM request_limits WHERE reset_at < ?')
    .bind(now)
    .run();
}
