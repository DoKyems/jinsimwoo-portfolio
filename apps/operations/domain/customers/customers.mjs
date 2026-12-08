import { customerSuggestions } from './customer-suggestions.mjs';
import { customerIdentity, customerSources } from './customer-directory.mjs';
const clean = (value) =>
  typeof value === 'string' ? value.normalize('NFKC').trim() : '';
export const customerKey = customerIdentity;
export function importCustomers(store, body, digest, now = Date.now()) {
  store.customerImports ??= [];
  const previous = store.customerImports.find((i) => i.digest === digest);
  if (previous) return { ...previous, alreadyImported: true };
  if (
    !Array.isArray(body.customers) ||
    body.customers.length > 10000 ||
    !Array.isArray(body.issues) ||
    body.issues.length > 1000
  )
    throw Error('고객 명단 형식이 올바르지 않습니다.');
  const input = body.customers.map((r) => {
    const name = clean(r.name),
      phone = clean(r.phone);
    if (
      !name ||
      name.length > 100 ||
      /[\u0000-\u001f]/.test(name) ||
      !/^0\d{8,10}$/.test(phone) ||
      !Number.isInteger(r.sourceRow) ||
      r.sourceRow < 1
    )
      throw Error('고객 이름·전화번호·원본 행을 확인하세요.');
    return {
      name,
      phone,
      sourceRow: r.sourceRow,
      sourceSheet: clean(r.sourceSheet).slice(0, 100),
    };
  });
  const issues = body.issues.map((r) => {
    if (!Number.isInteger(r.row) || r.row < 1)
      throw Error('확인 대상 행이 올바르지 않습니다.');
    return {
      name: clean(r.name).slice(0, 100),
      phone: clean(r.phone).slice(0, 100),
      sourceRow: r.row,
      sourceSheet: clean(r.sheet).slice(0, 100),
      reason: '전화번호 확인 필요',
    };
  });
  store.customers ??= [];
  const existing = new Set(
    store.customers.flatMap((c) => [customerKey(c), ...(c.aliases || [])]),
  );
  let added = 0,
    duplicates = 0;
  for (const r of input) {
    const key = customerKey(r);
    if (existing.has(key)) {
      duplicates++;
      continue;
    }
    existing.add(key);
    store.customers.push({
      id: crypto.randomUUID(),
      ...r,
      sourceImport: digest,
      createdAt: now,
    });
    added++;
  }
  const result = {
    digest,
    source: clean(body.source).slice(0, 120),
    sourceSha256: clean(body.sourceSha256),
    added,
    duplicates,
    sourceDuplicates: body.sourceDuplicates || 0,
    review: issues.length,
    total: store.customers.length,
    at: now,
  };
  store.customerImportIssues ??= [];
  store.customerImportIssues.push(
    ...issues.map((r) => ({ ...r, sourceImport: digest })),
  );
  store.customerImports.push(result);
  return result;
}
export function findCustomers(store, query = '') {
  const { customers, reservations } = customerSources(store);
  return customerSuggestions(reservations, query, customers);
}
export function importStatus(store, digest) {
  const record = store.customerImports?.find((i) => i.digest === digest);
  if (!record) return null;
  return {
    ...record,
    storedFromImport: store.customers.filter((c) => c.sourceImport === digest)
      .length,
    storedReview: store.customerImportIssues.filter(
      (c) => c.sourceImport === digest,
    ).length,
  };
}
