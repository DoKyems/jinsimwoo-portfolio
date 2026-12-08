import { createHash } from 'node:crypto';
import { requireManager } from '../accounts/access.mjs';
import { createCustomerSuggestionIndex } from './customer-suggestions.mjs';

const clean = (value) =>
  typeof value === 'string' ? value.normalize('NFKC').trim() : '';
export const customerPhone = (value) =>
  clean(value)
    .replace(/^\+82\s*/, '0')
    .replace(/[^\d+]/g, '');
export const customerIdentity = (value) =>
  clean(value.name) + '\0' + customerPhone(value.phone);
const keys = (value) => [customerIdentity(value), ...(value.aliases || [])];
const deleted = (value) => value.deletedAt != null;
const collator = new Intl.Collator('ko', { numeric: true });

// A managed profile owns its former identities too. Historical reservations stay
// untouched; only directory/recommendation/broadcast projections use this mapping.
export function customerSources(store, includeDeleted = false) {
  const owners = new Map();
  const directory = store.customers || [];
  for (const customer of directory) {
    if (!customer.directoryRevision) continue;
    for (const key of keys(customer)) owners.set(key, customer);
  }
  const customers = directory.filter((customer) => {
    const owner = owners.get(customerIdentity(customer));
    return (
      (!owner || owner === customer) && (includeDeleted || !deleted(customer))
    );
  });
  const reservations = [];
  for (const reservation of store.reservations || []) {
    const owner = owners.get(customerIdentity(reservation));
    if (owner && deleted(owner) && !includeDeleted) continue;
    reservations.push(
      owner
        ? { ...reservation, name: owner.name, phone: owner.phone }
        : reservation,
    );
  }
  return { customers, reservations };
}

function directoryGroups(store) {
  const groups = new Map();
  const sources = customerSources(store, true);
  function group(record) {
    if (!clean(record.name)) return null;
    const key = customerIdentity(record);
    if (!groups.has(key))
      groups.set(key, {
        key,
        profile: null,
        reservations: [],
        reservationIds: new Set(),
      });
    return groups.get(key);
  }
  for (const customer of sources.customers) {
    const entry = group(customer);
    if (entry && (!entry.profile || customer.directoryRevision))
      entry.profile = customer;
  }
  for (const reservation of sources.reservations) {
    const entry = group(reservation);
    if (!entry || entry.reservationIds.has(reservation.id)) continue;
    entry.reservationIds.add(reservation.id);
    entry.reservations.push(reservation);
  }
  return [...groups.values()].map((entry) => {
    const profile = entry.profile || {};
    entry.reservations.sort((a, b) =>
      `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`),
    );
    const latest = entry.reservations[0];
    const [name, phone] = entry.key.split('\0');
    return {
      ...entry,
      id:
        profile.id ||
        'history-' + createHash('sha256').update(entry.key).digest('hex'),
      name,
      phone,
      memo: profile.memo || '',
      revision: profile.directoryRevision || 0,
      deletedAt: profile.deletedAt ?? null,
      count: entry.reservations.length,
      lastDate: latest?.date || null,
    };
  });
}
const summary = ({
  id,
  name,
  phone,
  memo,
  revision,
  deletedAt,
  count,
  lastDate,
}) => ({ id, name, phone, memo, revision, deletedAt, count, lastDate });

function customerCleanupPlan(store) {
  const active = directoryGroups(store).filter((c) => c.deletedAt == null);
  const sources = customerSources(store);
  const ranks = new Map(
    createCustomerSuggestionIndex(sources.reservations, sources.customers).map(
      ({ customer }, index) => [customer.key, index],
    ),
  );
  const names = new Set(),
    targets = [];
  let withoutPhone = 0,
    duplicates = 0;
  active.sort(
    (a, b) =>
      (ranks.get(a.name + ':' + a.phone.replace(/\D/g, '')) ?? Infinity) -
      (ranks.get(b.name + ':' + b.phone.replace(/\D/g, '')) ?? Infinity),
  );
  for (const entry of active) {
    if (!/\d/.test(entry.phone)) {
      withoutPhone++;
      targets.push(entry);
    } else if (names.has(entry.name)) {
      duplicates++;
      targets.push(entry);
    } else names.add(entry.name);
  }
  return {
    targets,
    preview: {
      fingerprint: createHash('sha256')
        .update(
          JSON.stringify([store.customers || [], store.reservations || []]),
        )
        .digest('hex'),
      before: active.length,
      withoutPhone,
      duplicates,
      total: targets.length,
      remaining: active.length - targets.length,
    },
  };
}

export function previewCustomerCleanup(store, actor) {
  requireManager(actor);
  return customerCleanupPlan(store).preview;
}

export function cleanupCustomers(store, actor, fingerprint, now = Date.now()) {
  requireManager(actor);
  const { targets, preview } = customerCleanupPlan(store);
  if (typeof fingerprint !== 'string' || fingerprint !== preview.fingerprint)
    throw Error('손님 정보가 변경됐습니다. 정리 대상을 다시 확인하세요.');
  // The transaction writes once. Tombstones retain aliases and import metadata,
  // so old reservations cannot recreate deleted suggestions; bookings/SMS stay intact.
  const ids = new Set(),
    identities = new Set();
  const profiles = targets.map((entry) => {
    ids.add(entry.id);
    for (const key of [entry.key, ...(entry.profile?.aliases || [])])
      identities.add(key);
    return {
      ...(entry.profile || {}),
      id: entry.id,
      name: entry.name,
      phone: entry.phone,
      memo: entry.memo,
      aliases: entry.profile?.aliases || [],
      directoryRevision: entry.revision + 1,
      deletedAt: now,
      createdAt: entry.profile?.createdAt ?? now,
      updatedAt: now,
      updatedBy: actor.id,
    };
  });
  if (profiles.length)
    store.customers = (store.customers || [])
      .filter((c) => !ids.has(c.id) && !identities.has(customerIdentity(c)))
      .concat(profiles);
  return { ...preview, deleted: profiles.length };
}

export function listCustomerDirectory(store, actor, options = {}) {
  requireManager(actor);
  const all = directoryGroups(store);
  const q = clean(options.q).toLocaleLowerCase(),
    digits = q.replace(/\D/g, '');
  const matches = all.filter(
    (c) =>
      (c.deletedAt != null) === !!options.deleted &&
      (!q ||
        c.name.toLocaleLowerCase().includes(q) ||
        c.memo.toLocaleLowerCase().includes(q) ||
        (digits && c.phone.includes(digits))),
  );
  matches.sort(
    (a, b) =>
      (options.sort === 'recent'
        ? (b.lastDate || '').localeCompare(a.lastDate || '')
        : 0) ||
      collator.compare(a.name, b.name) ||
      a.phone.localeCompare(b.phone) ||
      a.id.localeCompare(b.id),
  );
  const pages = Math.max(1, Math.ceil(matches.length / 20));
  const page = Math.min(
    pages,
    Math.max(1, Math.floor(Number(options.page) || 1)),
  );
  return {
    customers: matches.slice((page - 1) * 20, page * 20).map(summary),
    total: matches.length,
    page,
    pages,
    counts: {
      active: all.filter((c) => c.deletedAt == null).length,
      deleted: all.filter((c) => c.deletedAt != null).length,
    },
  };
}

export function customerDetail(store, actor, id) {
  requireManager(actor);
  const entry = directoryGroups(store).find((c) => c.id === id);
  if (!entry)
    throw Error('손님 정보를 찾을 수 없습니다. 목록을 새로고침하세요.');
  return {
    ...summary(entry),
    reservations: entry.reservations.slice(0, 30).map((r) => ({
      id: r.id,
      date: r.date,
      time: r.time,
      guests: r.guests,
      tableIds: r.tableIds || [r.tableId],
    })),
  };
}

export function changeCustomer(store, actor, body, now = Date.now()) {
  requireManager(actor);
  if (
    !body ||
    !['create', 'update', 'delete', 'restore'].includes(body.type) ||
    typeof body.id !== 'string' ||
    body.id.length < 3 ||
    body.id.length > 100
  )
    throw Error('요청을 확인하세요.');
  const all = directoryGroups(store),
    entry = all.find((c) => c.id === body.id);
  const creating = body.type === 'create';
  if (!creating && !entry)
    throw Error('손님 정보가 변경됐습니다. 다시 열어 주세요.');
  if (!creating && entry.revision !== body.revision)
    throw Error('다른 기기에서 정보가 변경됐습니다. 다시 열어 주세요.');
  let name = entry?.name,
    phone = entry?.phone,
    memo = entry?.memo;
  if (creating || body.type === 'update') {
    if (typeof body.phone !== 'string' || typeof body.memo !== 'string')
      throw Error('전화번호와 메모를 확인하세요.');
    name = clean(body.name);
    phone = customerPhone(body.phone);
    memo = clean(body.memo);
    if (!name || name.length > 100 || /[\u0000-\u001f]/.test(name))
      throw Error('손님 이름을 100자 이내로 입력하세요.');
    if (
      (clean(body.phone) && !phone) ||
      (phone && !/^(?:0\d{8,10}|\+[1-9]\d{7,14})$/.test(phone)) ||
      /[^\d+\s().-]/.test(clean(body.phone))
    )
      throw Error('전화번호를 확인하세요.');
    if (
      memo.length > 500 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(memo)
    )
      throw Error('메모는 500자 이내로 입력하세요.');
    if (creating && entry) {
      if (
        entry.deletedAt == null &&
        entry.name === name &&
        entry.phone === phone &&
        entry.memo === memo
      )
        return summary(entry);
      throw Error('이미 등록된 손님입니다. 목록을 확인하세요.');
    }
    const identity = customerIdentity({ name, phone });
    const conflict = all.find(
      (c) =>
        c.id !== body.id &&
        [c.key, ...(c.profile?.aliases || [])].includes(identity),
    );
    if (conflict)
      throw Error(
        conflict.deletedAt != null
          ? '삭제 목록에 있는 손님입니다. 먼저 복원해 주세요.'
          : '같은 이름과 전화번호로 등록된 손님이 있습니다.',
      );
  }
  if (body.type === 'update' && entry.deletedAt != null)
    throw Error('삭제한 손님은 복원 후 수정하세요.');
  const identity = customerIdentity({ name, phone });
  const identities = new Set([
    identity,
    ...(entry ? [entry.key, ...(entry.profile?.aliases || [])] : []),
  ]);
  const profile = {
    ...(entry?.profile || {}),
    id: body.id,
    name,
    phone,
    memo,
    aliases: [...identities].filter((key) => key !== identity),
    directoryRevision: (entry?.revision || 0) + 1,
    deletedAt:
      body.type === 'delete'
        ? now
        : body.type === 'restore'
          ? null
          : (entry?.deletedAt ?? null),
    createdAt: entry?.profile?.createdAt ?? now,
    updatedAt: now,
    updatedBy: actor.id,
  };
  store.customers = (store.customers || []).filter(
    (c) => c.id !== body.id && !identities.has(customerIdentity(c)),
  );
  store.customers.push(profile);
  return {
    ...summary({
      ...profile,
      revision: profile.directoryRevision,
      count: entry?.count || 0,
      lastDate: entry?.lastDate || null,
    }),
  };
}
