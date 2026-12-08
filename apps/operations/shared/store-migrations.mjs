// A fresh portfolio database has no store-specific account migrations.
export function migrateRoles(store) {
  store.migrations ??= {};
  if (store.migrations.rolesV2) return;
  for (const user of store.users) {
    if (user.managerInvited && user.role === 'employee' && !user.disabled)
      user.role = 'manager';
    delete user.managerInvited;
  }
  store.adminHash = '';
  store.migrations.rolesV2 = true;
}
