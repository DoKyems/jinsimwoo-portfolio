export function applyPushResults(store, results, now = Date.now()) {
  let failed = false,
    succeeded = false;
  for (const result of results) {
    const current = store.outbox.find((j) => j.id === result.id);
    if (
      !current ||
      current.attempts !== result.attempts ||
      current.leaseUntil !== result.leaseUntil
    )
      continue;
    const subscription = store.subscriptions.find(
      (sub) => sub.id === current.subscriptionId,
    );
    const user = store.users?.find((user) => user.id === subscription?.userId);
    // Bounded operational history, deliberately excluding notice IDs, customer
    // content, device endpoints and credentials. "sent" means provider accepted.
    store.pushDeliveries = [
      ...(store.pushDeliveries || []),
      {
        at: now,
        kind: current.kind || 'unknown',
        role: user?.role || 'unknown',
        status: result.status,
        httpStatus: result.httpStatus || null,
        attempt: current.attempts,
      },
    ]
      .filter((entry) => entry.at > now - 86400000)
      .slice(-100);
    if (result.status === 'failed') {
      failed = true;
      continue;
    }
    store.outbox = store.outbox.filter((j) => j.id !== result.id);
    if (result.status === 'expired')
      store.subscriptions = store.subscriptions.filter(
        (s) => s.id !== result.subscriptionId,
      );
    if (result.status === 'sent') succeeded = true;
  }
  if (failed)
    store.pushError =
      '알림 전송을 재시도하고 있어요. 기기의 알림 권한도 확인해 주세요.';
  else if (succeeded) store.pushError = null;
}
