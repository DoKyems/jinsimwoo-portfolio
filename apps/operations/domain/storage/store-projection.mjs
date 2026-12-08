// This query is only for read-only app screens. Never write its reduced payload
// back to storage: changes must read the complete row with the CAS transaction.
export const screenStoreQuery = `SELECT revision, json_remove(payload,
  '$.customers', '$.customerImports', '$.customerImportIssues',
  '$.customerBroadcasts', '$.archives', '$.payrollAttendance', '$.employmentProfiles', '$.employmentCleanup') AS payload FROM store WHERE id = ?`;

export const officeStoreQuery = `SELECT revision, json_remove(payload,
  '$.customers', '$.customerImports', '$.customerImportIssues', '$.customerBroadcasts',
  '$.employmentProfiles', '$.employmentCleanup') AS payload FROM store WHERE id = ?`;
