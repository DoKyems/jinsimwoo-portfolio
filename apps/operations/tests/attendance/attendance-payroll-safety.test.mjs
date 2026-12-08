import test from 'node:test';
import assert from 'node:assert/strict';
import { newShift } from '../../domain/assignments/rotation.mjs';
import {
  markAttendance,
  ownAttendance,
  punchOwnAttendance,
} from '../../domain/attendance/workforce.mjs';
import { officeSnapshot } from '../../domain/office/office-access.mjs';
import {
  validateEdits,
  payrollTotals,
  reconcileDocuments,
} from '../../domain/office/office-model.mjs';
import {
  pruneCustomerReminders,
  migrateRecipientLinks,
} from '../../domain/customers/customer-reminders.mjs';
import { migrateReservationNoticeIds } from '../../domain/notifications/reservation-notifications.mjs';
import { parseWorkbook, sampleWorkbook } from '../../domain/office/office-workbook.mjs';
import ExcelJS from 'exceljs';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const start = Date.parse('2026-12-02T18:00:00+09:00');
const end = Date.parse('2026-12-03T00:10:00+09:00');
const manager = { id: 'boss', role: 'manager', name: '검증 관리자' };
const date = '2026-12-02';
test('당일 대체 근무는 본인 버튼과 관리자 배정표가 한 구간을 공유하고 다음 날 퇴근을 보완한다', () => {
  const user = { role: 'employee', id: 'e', name: '검증 직원' };
  const store = {
    users: [user, manager],
    workCalendar: { days: {}, closedDates: {} },
    shift: newShift(start),
  };
  const person = {
    ...user,
    id: 'row',
    userId: user.id,
    attendance: 'pending',
    blockedTables: [],
  };
  store.shift.employees.push(person);
  const command = (cmd, at) =>
    punchOwnAttendance(
      store,
      user,
      {
        shiftId: store.shift.id,
        revision: ownAttendance(store, user).revision,
        command: cmd,
      },
      at,
    );
  command('in', start);
  assert.equal(person.attendance, 'present');
  markAttendance(store, manager, person.id, 'left', end);
  assert.equal(ownAttendance(store, user).status, 'left');
  command('resume', end + 1);
  command('out', end + 2);
  assert.equal(person.attendanceEntries.length, 1);
  const snapshot = officeSnapshot(store, manager, end + 3);
  const entry = snapshot.days[date].entries[0];
  assert.equal(entry.unscheduled, true);
  const doc = {
    id: 'd',
    recognized: true,
    employeeName: user.name,
    hourlyRate: 10000,
    rows: [
      {
        id: 'r',
        sourceRow: 4,
        date,
        inTime: '18:00',
        outTime: '#REF!',
        note: '',
      },
    ],
  };
  const row = reconcileDocuments([doc], snapshot).documents[0].rows[0];
  assert.deepEqual(
    [row.inTime, row.outTime, row.minutes, row.status],
    ['18:00', '00:10', 370, 'extra'],
  );
});
test('본인 근무 버튼은 직급·당일 명단을 지키고 지원 직급을 배정표에 넣지 않는다', () => {
  for (const role of [
    'newcomer',
    'employee',
    'manager',
    'male_staff',
    'developer',
    'owner',
    'tablet',
  ]) {
    const user = { role, id: 'u', name: '검증' };
    const store = {
      users: [user],
      shift: newShift(start),
      workCalendar: { days: {}, closedDates: {} },
    };
    if (['owner', 'developer'].includes(role)) {
      punchOwnAttendance(
        store,
        user,
        { shiftId: store.shift.id, revision: 0, command: 'in' },
        start,
      );
      assert.equal(ownAttendance(store, user).status, 'present');
      assert.equal(store.shift.employees.length, 0);
    } else assert.equal(ownAttendance(store, user), null);
  }
});
test('중복된 급여 시간은 확정 전에 보류하고 오류·분리 근무·명시적 제외를 각각 처리한다', () => {
  const doc = {
    id: 'd',
    recognized: true,
    employeeName: '검증',
    hourlyRate: 10000,
    rows: ['r', 's'].map((id, i) => ({
      id,
      sourceRow: i + 4,
      date,
      inTime: '18:00',
      outTime: '23:00',
      note: '',
    })),
  };
  const compute = (edits = {}) =>
    reconcileDocuments([doc], { people: [], days: {}, workDate: date }, edits)
      .documents;
  const duplicate = compute();
  assert.equal(payrollTotals(duplicate[0].rows, 10000).amount, null);
  assert.throws(() => validateEdits(duplicate), /겹칩니다/);
  assert.throws(
    () => validateEdits(compute({ s: { outTime: 'NO DATA' } })),
    /시간 형식/,
  );
  const excluded = compute({ s: { excludeDuplicate: true } });
  validateEdits(excluded);
  assert.deepEqual(payrollTotals(excluded[0].rows, 10000), {
    minutes: 300,
    amount: 50000,
  });
  const split = compute({ s: { inTime: '23:15', outTime: '00:15' } });
  validateEdits(split);
  assert.equal(payrollTotals(split[0].rows, 10000).minutes, 360);
});
test('숨김 급여 시트 상태가 브라우저에 전달된다', async () => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await sampleWorkbook());
  book.worksheets[0].state = 'veryHidden';
  const docs = await parseWorkbook(
    await book.xlsx.writeBuffer(),
    '예제.xlsx',
    'source',
  );
  assert.equal(docs[0].hidden, true);
});
test('같은 원본을 작업자에서 두 번 저장하고 다시 읽을 수 있다', async () => {
  const workerUrl = new URL('../../app/office/office-worker.ts', import.meta.url);
  const workbookUrl = new URL('../../domain/office/office-workbook.mjs', import.meta.url);
  const source = (await readFile(workerUrl, 'utf8')).replace(
    '@/domain/office/office-workbook.mjs',
    workbookUrl.href,
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ES2022,
    },
  });
  let response;
  const scope = {
    postMessage(message, transfers = []) {
      response = structuredClone(message, { transfer: transfers });
    },
  };
  const previous = globalThis.self;
  globalThis.self = scope;
  try {
    await import(
      'data:text/javascript;base64,' +
        Buffer.from(outputText).toString('base64')
    );
    const request = async (type, payload) => {
      await scope.onmessage({ data: { id: type, type, payload } });
      assert.ifError(response.error);
      return response.value;
    };
    const original = new Uint8Array(await sampleWorkbook());
    const { documents, errors } = await request('import', {
      files: [{ name: '근태.xlsx', bytes: new Uint8Array(original) }],
    });
    assert.deepEqual(errors, []);
    for (let pass = 0; pass < 2; pass++) {
      const { bytes } = await request('export', { documents, single: true });
      assert.deepEqual(bytes, original);
    }
    const remapped = await request('remap', {
      sourceId: documents[0].sourceId,
    });
    assert.equal(remapped.length, documents.length);
  } finally {
    if (previous === undefined) delete globalThis.self;
    else globalThis.self = previous;
  }
});
test('문자 보관 기간 정리와 이전 수신자 링크 교체는 새 발송을 만들지 않는다', () => {
  const token = 'b'.repeat(48);
  const record = {
    id: 'res-000000',
    name: '새 손님',
    phone: '01022222222',
    detailsToken: token,
  };
  const store = {
    reservations: [record],
    customerMessages: {
      jobs: [
        {
          status: 'sent',
          date: '2026-04-01',
          name: '이전 손님',
          phone: '01011111111',
          reservationId: record.id,
          text: '/reservation/' + token,
        },
      ],
    },
  };
  migrateRecipientLinks(store);
  assert.notEqual(record.detailsToken, token);
  const updated = record.detailsToken;
  migrateRecipientLinks(store);
  assert.equal(record.detailsToken, updated);
  pruneCustomerReminders(store, start);
  assert.equal(store.customerMessages.jobs.length, 0);
  const id = 'reservation:res-000000:' + token + ':1:등록';
  const delivery = {
    notices: [{ id }],
    outbox: [{ id: id + ':sub', noticeId: id, eventId: id }],
  };
  migrateReservationNoticeIds(delivery);
  assert.equal(delivery.notices[0].id, delivery.outbox[0].eventId);
  assert.ok(!JSON.stringify(delivery).includes(token));
});
