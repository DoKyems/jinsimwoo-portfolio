import test from 'node:test';
import assert from 'node:assert/strict';
import { staffSections } from '../../domain/accounts/staff-directory.mjs';
import {
  completePayroll,
  missingPayroll,
  EMPLOYMENT_CONSENT_VERSION,
} from '../../domain/accounts/employment.mjs';
import { attendanceMonth } from '../../domain/attendance/attendance-ledger.mjs';
import {
  archiveWorkShift,
  payrollPunches,
} from '../../domain/attendance/payroll-attendance.mjs';
import { workHistory } from '../../domain/attendance/workforce.mjs';

test('직원 그룹은 겸직을 한 번만 표시하고 비활성 손CEO도 제외한다', () => {
  const users = [
    'owner',
    'manager',
    'male_staff',
    'employee',
    'newcomer',
    'developer',
    'tablet',
    'employee',
    'owner',
  ].map((role, i) => ({
    role,
    id: String(i),
    name: '가' + i,
    disabled: i > 6,
    additionalRoles: i === 5 ? ['male_staff'] : [],
  }));
  const groups = staffSections(users);
  assert.deepEqual(
    groups.map((g) => g.label),
    ['조장', '남직원', '직원', '신입', '운영 계정', '비활성'],
  );
  assert.deepEqual(
    groups[1].people.map((u) => u.id),
    ['2', '5'],
  );
  assert.deepEqual(
    staffSections(users, '가7')[0].people.map((u) => u.id),
    ['7'],
  );
});

test('급여 보완은 빈 항목만 저장하고, 이미 제출한 동의·서류·식별번호를 보존한다', () => {
  const fields = {
    personalConsent: true,
    consentVersion: EMPLOYMENT_CONSENT_VERSION,
    bank: '검증은행',
    accountNumber: '000-0000',
    residentNumber: '9901011234567',
  };
  const old = {
    residentNumber: '0001013000000',
    consent: { at: 1, health: true },
    documents: { contract: { key: 'test' } },
  };
  assert.deepEqual(missingPayroll(old), {
    resident: false,
    bank: true,
    account: true,
  });
  const next = completePayroll(old, fields);
  assert.equal(next.residentNumber, old.residentNumber);
  assert.equal(next.accountNumber, '0000000');
  assert.deepEqual(next.documents, old.documents);
  assert.deepEqual(next.consent, old.consent);
  assert.throws(
    () => completePayroll(null, { ...fields, personalConsent: false }),
    /동의/,
  );
  assert.throws(
    () => completePayroll(null, { ...fields, residentNumber: 'invalid' }),
    /13자리/,
  );
  assert.equal(completePayroll(null, fields).consent, undefined);
  assert.deepEqual(missingPayroll(next), {
    resident: false,
    bank: false,
    account: false,
  });
});

test('근태는 지원 출근, 자정을 넘긴 분할 근무, 수동 등록, 과거 요약을 영업일에 연결한다', () => {
  const date = '2026-11-30',
    t = (s) => Date.parse(s + '+09:00');
  const entry = {
    inAt: t(date + 'T18:00'),
    outAt: t('2026-12-01T00:10'),
    outSource: 'attendance',
  };
  const support = {
    id: 's',
    userId: 's',
    name: '지원',
    attendance: 'present',
    attendanceEntries: [entry, { inAt: t('2026-12-01T01:00'), outAt: null }],
  };
  const store = {
    users: [{ id: 's', name: '지원' }],
    shift: {
      id: 'now',
      date,
      employees: [],
      supportAttendance: [support],
      removedEmployees: [
        {
          id: 'g',
          name: '당일신입',
          attendance: 'left',
          attendanceEntries: [entry],
        },
      ],
    },
    archives: [],
    payrollAttendance: {
      '2026-11-01': {
        'user:s': { inTime: '18:00', outTime: '00:10' },
        'guest:과거': { review: true },
      },
    },
  };
  const rows = attendanceMonth(store, '2026-11', t('2026-12-01T01:45'));
  assert.equal(rows.length, 5);
  assert.equal(rows.filter((r) => r.nextOut && r.minutes === 370).length, 3);
  assert.equal(rows.find((r) => r.status === 'working').minutes, 45);
  assert.equal(rows.find((r) => r.status === 'review').minutes, null);
  assert.equal(workHistory(store).s.length, 1);
  assert.equal(attendanceMonth(store, '2026-12').length, 0);
  assert.throws(() => attendanceMonth(store, '2026-13'));
});

test('30개 영업 기록 이후에도 분할 근무와 마감 시간을 보존하고 시급 계산에는 기존 요약만 제공한다', () => {
  const date = '2026-10-01',
    start = Date.parse(date + 'T18:00+09:00');
  const store = { users: [], shift: null, archives: [], payrollAttendance: {} };
  const work = (id, entries) => ({
    id,
    date,
    employees: [
      {
        id: 'staff',
        name: '새직원',
        attendance: 'left',
        attendanceEntries: entries,
      },
    ],
  });
  archiveWorkShift(
    store,
    work('a', [
      { inAt: start, outAt: start + 600000, outSource: 'attendance' },
    ]),
  );
  archiveWorkShift(
    store,
    work('b', [
      { inAt: start + 660000, outAt: start + 1260000, outSource: 'attendance' },
      {
        inAt: start + 1320000,
        outAt: start + 1920000,
        outSource: 'finish-shift',
      },
    ]),
  );
  for (let i = 0; i < 30; i++)
    archiveWorkShift(store, { id: String(i), date, employees: [] });
  const rows = attendanceMonth(store, '2026-10');
  assert.deepEqual(
    rows.map((row) => row.status),
    ['done', 'done', 'closed'],
  );
  assert.deepEqual(
    rows.map((row) => row.minutes),
    [10, 10, 10],
  );
  assert.deepEqual(payrollPunches(store)[date]['guest:새직원'], {
    review: true,
  });
});
