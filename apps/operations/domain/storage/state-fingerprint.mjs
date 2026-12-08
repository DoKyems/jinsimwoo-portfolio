// Heartbeats must not invalidate an otherwise identical authorized screen.
// The server rechecks session, role, time-dependent notices and health first.
export function screenPayload(snapshot) {
  const { now, schedulerSeenAt, revision, ...screen } = snapshot;
  return JSON.stringify(screen);
}
