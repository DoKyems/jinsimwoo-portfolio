import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listCustomerDirectory,
  customerDetail,
  changeCustomer,
} from '../../domain/customers/customer-directory.mjs';
import { findCustomers, importCustomers } from '../../domain/customers/customers.mjs';
import {
  broadcastRecipients,
  prepareBroadcast,
  startBroadcast,
  claimBroadcast,
} from '../../domain/customers/customer-broadcasts.mjs';
const actor = { id: 'manager', name: '관리', role: 'manager' };
const base = () => ({
  users: [actor],
  customers: [
    {
      id: 'customer-001',
      name: '가람',
      phone: '01011112222',
      sourceImport: 'legacy',
      createdAt: 1,
    },
  ],
  reservations: [
    {
      id: 'booking-001',
      name: '가람',
      phone: '+821011112222',
      date: '2026-10-30',
      time: '18:00',
      guests: 2,
      tableId: 4,
      smsEnabled: true,
    },
    {
      id: 'booking-002',
      name: '나래',
      phone: '01033334444',
      date: '2026-10-28',
      time: '19:00',
      guests: 3,
      tableId: 2,
    },
  ],
  customerMessages: {
    jobs: [{ reservationId: 'booking-001', status: 'queued' }],
  },
});
const row = (s, name = '가람', deleted = false) =>
  listCustomerDirectory(s, actor, { q: name, deleted }).customers[0];
const command = (s, type, name = '가람', extra = {}) => {
  const c = row(s, name, type === 'restore');
  return changeCustomer(
    s,
    actor,
    { type, id: c.id, revision: c.revision, ...extra },
    100,
  );
};

test('기존 엑셀과 예약 고객을 합쳐 검색하고 예약 1건은 한 번만 센다', () => {
  const s = base(),
    before = structuredClone(s);
  const list = listCustomerDirectory(s, actor, {});
  assert.equal(list.total, 2);
  assert.equal(row(s).count, 1);
  assert.equal(listCustomerDirectory(s, actor, { q: '1111-2222' }).total, 1);
  assert.equal(
    customerDetail(s, actor, row(s).id).reservations[0].id,
    'booking-001',
  );
  assert.deepEqual(s, before);
});
test('손님 정보 수정은 예약·문자 원본을 유지하고 추천에 새 정보만 반영한다', () => {
  const s = base(),
    before = structuredClone(s);
  command(s, 'update', '가람', {
    name: '가람수정',
    phone: '010-5555-6666',
    memo: '창가 선호',
  });
  assert.deepEqual(s.reservations, before.reservations);
  assert.deepEqual(s.customerMessages, before.customerMessages);
  assert.equal(findCustomers(s, '가람')[0].phone, '01055556666');
  assert.equal(findCustomers(s, '11112222').length, 0);
  assert.equal(row(s, '가람수정').count, 1);
  assert.equal(row(s, '창가').memo, '창가 선호');
  assert.equal(broadcastRecipients(s).phones.includes('01011112222'), false);
});
test('기존 고객 삭제 후 과거 예약에서 되살아나지 않으며 복원할 수 있다', () => {
  const s = base(),
    before = structuredClone(s);
  command(s, 'delete');
  assert.equal(row(s), undefined);
  assert.equal(findCustomers(s, '가람').length, 0);
  assert.deepEqual(broadcastRecipients(s).phones, ['01033334444']);
  assert.equal(row(s, '가람', true).count, 1);
  assert.deepEqual(s.reservations, before.reservations);
  assert.deepEqual(s.customerMessages, before.customerMessages);
  command(s, 'restore');
  assert.equal(findCustomers(s, '가람').length, 1);
});
test('예약 이력만 있는 손님도 수정·삭제할 수 있다', () => {
  const s = base();
  command(s, 'update', '나래', {
    name: '나래',
    phone: '01077778888',
    memo: '',
  });
  command(s, 'delete', '나래');
  assert.equal(row(s, '나래'), undefined);
  assert.equal(s.reservations[1].phone, '01033334444');
  command(s, 'restore', '나래');
  assert.equal(row(s, '나래').phone, '01077778888');
});
test('직원·태블릿·비활성 관리자는 손님 기록을 조회하거나 변경할 수 없다', () => {
  for (const user of [
    null,
    { role: 'employee' },
    { role: 'newcomer' },
    { role: 'tablet' },
    { role: 'manager', disabled: true },
  ]) {
    const s = base(),
      before = structuredClone(s);
    assert.throws(() => listCustomerDirectory(s, user), /관리자/);
    assert.throws(() => customerDetail(s, user, 'customer-001'), /관리자/);
    assert.throws(
      () =>
        changeCustomer(s, user, {
          type: 'delete',
          id: 'customer-001',
          revision: 0,
        }),
      /관리자/,
    );
    assert.deepEqual(s, before);
  }
});
test('오래된 수정·삭제 요청은 다른 기기에서 저장한 정보를 덮어쓰지 않는다', () => {
  const s = base();
  command(s, 'update', '가람', {
    name: '가람',
    phone: '01011112222',
    memo: '새 메모',
  });
  const before = structuredClone(s);
  assert.throws(
    () =>
      changeCustomer(s, actor, {
        type: 'delete',
        id: 'customer-001',
        revision: 0,
      }),
    /변경/,
  );
  assert.deepEqual(s, before);
});
test('새 손님 중복은 막고 이름이 같아도 전화번호가 다르면 구분한다', () => {
  const s = base();
  const create = (extra = {}) =>
    changeCustomer(s, actor, {
      type: 'create',
      id: 'customer-new',
      name: '가람',
      phone: '01011112222',
      memo: '',
      ...extra,
    });
  assert.throws(() => create(), /등록/);
  create({ phone: '01099990000' });
  assert.equal(listCustomerDirectory(s, actor, { q: '가람' }).total, 2);
  assert.throws(() => create({ id: 'another-new', phone: 'bad' }), /전화번호/);
});
test('삭제한 고객과 중복되는 신규 등록은 복원으로 안내한다', () => {
  const s = base();
  command(s, 'delete');
  assert.throws(
    () =>
      changeCustomer(s, actor, {
        type: 'create',
        id: 'customer-new',
        name: '가람',
        phone: '01011112222',
        memo: '',
      }),
    /복원/,
  );
});
test('수정 전 연락처를 재수입해도 과거 정보가 다시 나타나지 않는다', () => {
  const s = base();
  command(s, 'update', '가람', {
    name: '가람',
    phone: '01055556666',
    memo: '',
  });
  const result = importCustomers(
    s,
    {
      customers: [{ name: '가람', phone: '01011112222', sourceRow: 1 }],
      issues: [],
    },
    'new-import',
  );
  assert.equal(result.added, 0);
  assert.equal(findCustomers(s, '11112222').length, 0);
});
test('전체 문자 대기 중 삭제한 손님은 아직 발송하지 않은 묶음에서 제외한다', () => {
  const s = base(),
    quote = { sms: 20, lms: 50 };
  const preview = prepareBroadcast(s, actor, '운영 안내', quote, 10);
  startBroadcast(s, actor, preview.id, quote, 10000, 11);
  command(s, 'delete');
  assert.deepEqual(claimBroadcast(s, 101).phones, ['01033334444']);
});
test('검색·페이지는 안정적인 순서를 사용하고 범위 밖 페이지를 보정한다', () => {
  const s = {
    customers: Array.from({ length: 45 }, (_, i) => ({
      id: `customer-${i}`,
      name: `검증${String(i).padStart(2, '0')}`,
      phone: `010${String(i).padStart(8, '0')}`,
    })),
  };
  const p1 = listCustomerDirectory(s, actor, { page: 1 }),
    p2 = listCustomerDirectory(s, actor, { page: 2 });
  assert.equal(p1.customers.length, 20);
  assert.equal(p2.customers.length, 20);
  assert.equal(
    new Set([...p1.customers, ...p2.customers].map((c) => c.id)).size,
    40,
  );
  assert.equal(listCustomerDirectory(s, actor, { page: 99 }).page, 3);
});

test('중복된 기존 기록은 한 손님으로 관리하며 삭제·복원 후에도 하나로 유지된다', () => {
  const s = base();
  s.customers.push({
    id: 'duplicate-customer',
    name: '가람',
    phone: '010-1111-2222',
  });
  assert.equal(listCustomerDirectory(s, actor, { q: '가람' }).total, 1);
  command(s, 'delete');
  assert.equal(findCustomers(s, '가람').length, 0);
  command(s, 'restore');
  assert.equal(listCustomerDirectory(s, actor, { q: '가람' }).total, 1);
  assert.equal(row(s).count, 1);
});

test('여러 번 수정한 연락처도 하나의 예약 이력으로 유지하고 다른 손님과 합치지 않는다', () => {
  const s = base();
  command(s, 'update', '가람', {
    name: '가람',
    phone: '01055556666',
    memo: '',
  });
  command(s, 'update', '가람', {
    name: '가람',
    phone: '01011112222',
    memo: '재확인',
  });
  assert.equal(row(s).count, 1);
  assert.equal(findCustomers(s, '55556666').length, 0);
  const before = structuredClone(s);
  assert.throws(
    () =>
      command(s, 'update', '나래', {
        name: '가람',
        phone: '01055556666',
        memo: '',
      }),
    /등록/,
  );
  assert.deepEqual(s, before);
});

test('전화번호 없는 손님과 복수 테이블 예약을 읽고 관리할 수 있다', () => {
  const s = base();
  s.reservations.push({
    id: 'booking-group',
    name: '단체',
    phone: '',
    date: '2026-11-01',
    time: '18:00',
    guests: 10,
    tableIds: [3, 4],
  });
  const c = row(s, '단체');
  assert.equal(c.count, 1);
  assert.deepEqual(
    customerDetail(s, actor, c.id).reservations[0].tableIds,
    [3, 4],
  );
  command(s, 'update', '단체', {
    name: '단체',
    phone: '',
    memo: '연락처 추후 확인',
  });
  command(s, 'delete', '단체');
  assert.equal(findCustomers(s, '단체').length, 0);
});
