import { integer, sqliteTable, text, index } from 'drizzle-orm/sqlite-core';
export const store = sqliteTable('store', {
  id: text('id').primaryKey(),
  revision: integer('revision').notNull().default(0),
  payload: text('payload').notNull(),
});
export const limits = sqliteTable('request_limits', {
  id: text('id').primaryKey(),
  count: integer('count').notNull(),
  resetAt: integer('reset_at').notNull(),
});
// Small, durable audit of explicitly requested account role migrations.
export const accountRoleMigrations = sqliteTable('account_role_migrations', {
  changeKey: text('change_key').primaryKey(),
  userId: text('user_id').notNull(),
  userName: text('user_name').notNull(),
  previousRole: text('previous_role').notNull(),
  newRole: text('new_role').notNull(),
  appliedAt: integer('applied_at'),
});
export const employeeAccessEvents = sqliteTable(
  'employee_access_events',
  {
    id: text('id').primaryKey(),
    actorId: text('actor_id').notNull(),
    userId: text('user_id').notNull(),
    action: text('action').notNull(),
    at: integer('at').notNull(),
  },
  (table) => [index('employee_access_at').on(table.at)],
);
