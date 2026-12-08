import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { screenStoreQuery } from '../../domain/storage/store-projection.mjs';
import { calendarSnapshot } from '../../domain/calendar/work-calendar.mjs';
import { newShift } from '../../domain/assignments/rotation.mjs';
import {
  reminderPlan,
  customerMessageSnapshot,
} from '../../domain/customers/customer-reminders.mjs';

test('화면 조회는 고객 명단·과거 기록 전송을 줄이고 권한·현재 예약·스케줄은 보존한다', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(
      'CREATE TABLE store(id TEXT PRIMARY KEY, revision INTEGER, payload TEXT)',
    );
    const user = {
      id: 'developer',
      name: '가온',
      role: 'developer',
      additionalRoles: ['male_staff'],
    };
    const source = {
      users: [user],
      sessions: [{ hash: 'session-hash', userId: user.id, expiresAt: 123 }],
      shift: newShift(),
      reservations: [],
      migrations: { rolesV2: true },
      notices: [],
      customers: Array.from({ length: 2606 }, (_, i) => ({
        id: i,
        name: '고객' + i,
        phone: '01012345678',
      })),
      archives: Array.from({ length: 30 }, () => newShift()),
      customerImports: [{ id: 'import' }],
      customerImportIssues: [{ id: 'issue' }],
      customerBroadcasts: { jobs: [{ id: 'broadcast' }] },
      workCalendar: {
        closedDates: {},
        days: {
          '2026-10-01': {
            revision: 1,
            entries: [{ id: 'entry', userId: user.id, plannedStart: '16:30' }],
          },
        },
      },
    };
    const full = JSON.stringify(source);
    db.prepare('INSERT INTO store VALUES (?, ?, ?)').run('main', 1, full);
    const row = db.prepare(screenStoreQuery).get('main');
    const screen = JSON.parse(row.payload);
    assert.equal(row.revision, 1);
    for (const key of [
      'customers',
      'archives',
      'customerImports',
      'customerImportIssues',
      'customerBroadcasts',
    ])
      assert.equal(screen[key], undefined);
    for (const key of [
      'users',
      'sessions',
      'shift',
      'reservations',
      'notices',
      'migrations',
    ])
      assert.deepEqual(screen[key], source[key]);
    assert.deepEqual(
      calendarSnapshot(screen, user, 'all'),
      calendarSnapshot(source, user, 'all'),
    );
    assert.ok(Buffer.byteLength(row.payload) < Buffer.byteLength(full) / 10);
    assert.equal(
      db.prepare('SELECT payload FROM store WHERE id = ?').get('main').payload,
      full,
    );
    // Every read observes new permissions, rather than using a stale session cache.
    source.users[0].disabled = true;
    db.prepare('UPDATE store SET revision=2,payload=? WHERE id=?').run(
      JSON.stringify(source),
      'main',
    );
    const updated = db.prepare(screenStoreQuery).get('main');
    assert.equal(updated.revision, 2);
    assert.equal(JSON.parse(updated.payload).users[0].disabled, true);
  } finally {
    db.close();
  }
});

test('화면용 알림 계획은 문자 본문을 생성하지 않고 동일한 발송 대상·상태를 유지한다', () => {
  const now = Date.parse('2026-10-01T12:00:00+09:00');
  let rendered = 0;
  const reservation = {
    id: 'r',
    date: '2026-10-20',
    time: '18:30',
    name: '고객',
    phone: '01012345678',
    smsEnabled: true,
    createdAt: now,
    detailsToken: 'a'.repeat(48),
  };
  Object.defineProperty(reservation, 'guests', {
    get() {
      rendered++;
      return 2;
    },
  });
  const store = { reservations: [reservation] };
  const full = reminderPlan(store, now);
  assert.ok(rendered > 0);
  rendered = 0;
  const light = reminderPlan(store, now, false);
  assert.equal(rendered, 0);
  assert.deepEqual(
    light,
    full.map(({ text, ...plan }) => plan),
  );
  customerMessageSnapshot(store, true, now);
  assert.equal(rendered, 0);
});
