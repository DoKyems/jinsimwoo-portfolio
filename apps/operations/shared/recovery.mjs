import { createHash, timingSafeEqual } from 'node:crypto';
const digest = (value) => createHash('sha256').update(value).digest('hex');
const same = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const invalid = () =>
  Error(
    '재설정 링크가 만료되었거나 이미 사용되었습니다. 새 링크를 요청해 주세요.',
  );

// Issued only by the verified site owner through secret deployment configuration.
// Bound to the current password hash: a successful reset atomically consumes it.
export function recoveryOwner(store, configuration, token, now = Date.now()) {
  let config;
  try {
    config = JSON.parse(configuration || 'null');
  } catch {
    throw invalid();
  }
  if (
    !config ||
    typeof token !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(token) ||
    !Number.isFinite(config.expiresAt) ||
    config.expiresAt <= now ||
    !same(digest(token), config.tokenHash)
  )
    throw invalid();
  const owner = store.users.find(
    (user) => user.id === config.ownerId && user.role === 'owner',
  );
  if (!owner || !same(digest(owner.passwordHash), config.passwordFingerprint))
    throw invalid();
  return owner;
}
export function resetOwnerPassword(
  store,
  configuration,
  token,
  newHash,
  now = Date.now(),
) {
  const owner = recoveryOwner(store, configuration, token, now);
  if (
    !/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(newHash) ||
    newHash === owner.passwordHash
  )
    throw Error('새 비밀번호를 확인해 주세요.');
  owner.passwordHash = newHash;
  const devices = new Set(
    store.subscriptions.filter((s) => s.userId === owner.id).map((s) => s.id),
  );
  store.sessions = store.sessions.filter((s) => s.userId !== owner.id);
  store.subscriptions = store.subscriptions.filter(
    (s) => s.userId !== owner.id,
  );
  store.outbox = store.outbox.filter((job) => !devices.has(job.subscriptionId));
  return { ok: true, name: owner.name };
}
