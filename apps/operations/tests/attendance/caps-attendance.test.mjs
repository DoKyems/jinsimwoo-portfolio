import test from 'node:test';
import assert from 'node:assert/strict';
import { newShift } from '../../domain/assignments/rotation.mjs';
import { ownAttendance, punchOwnAttendance } from '../../domain/attendance/workforce.mjs';
import {
  archiveWorkShift,
  payrollPunches,
} from '../../domain/attendance/payroll-attendance.mjs';
import { officeSnapshot } from '../../domain/office/office-access.mjs';
import { reconcileDocuments } from '../../domain/office/office-model.mjs';
import { finishShift } from '../../domain/attendance/workday.mjs';
import ExcelJS from 'exceljs';
import {
  sampleWorkbook,
  parseWorkbook,
  exportWorkbook,
  cellValue,
  excelTime,
} from '../../domain/office/office-workbook.mjs';

const date = '2026-10-01';
const start = Date.parse(date + 'T18:03:00+09:00');
const end = Date.parse('2026-10-02T00:08:00+09:00');
const manager = { id: 'm', name: '관리', role: 'manager' };

test('CAPS checkout error cells and text are filled on the preceding shift and survive XLSX recalculation', async () => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await sampleWorkbook());
  const sheet = book.worksheets[0];
  for (const [n, value] of [
    [6, '#ERROR!'],
    [7, { error: '#REF!' }],
    [8, { formula: '#REF!', result: { error: '#REF!' } }],
  ]) {
    sheet.getCell('D' + n).value = 18 / 24;
    sheet.getCell('E' + n).value = value;
    sheet.getCell('G' + n).value = n === 7 ? 23 / 24 : 18 / 24;
    sheet.getCell('H' + n).value =
      n === 8 ? 23.5 / 24 : { formula: '#REF!', result: { error: '#VALUE!' } };
  }
  sheet.getCell('F6').value = {
    formula: '#REF!-D6',
    result: { error: '#REF!' },
  };
  sheet.getCell('E9').value = { formula: 'TIME(22,30,0)', result: 22.5 / 24 };
  const bytes = await book.xlsx.writeBuffer();
  const [doc] = await parseWorkbook(bytes, 'caps.xlsx', 'caps');
  assert.deepEqual(
    doc.rows.slice(0, 3).map((r) => r.outTime),
    ['#ERROR!', '#REF!', '#REF!'],
  );
  const person = { key: 'user:p', name: doc.employeeName };
  const days = Object.fromEntries(
    doc.rows
      .slice(0, 3)
      .map((r) => [
        r.date,
        { entries: [{ ...person, punch: { outTime: '00:10' } }] },
      ]),
  );
  const snapshot = { people: [person], workDate: '2026-02-03', days };
  const model = reconcileDocuments([doc], snapshot);
  const rows = model.documents[0].rows;
  assert.deepEqual(
    rows
      .slice(0, 3)
      .map((r) => [r.outTime, r.minutes, r.payMinutes, r.appFilled]),
    [
      ['00:10', 370, 370, ['outTime']],
      ['00:10', 370, 70, ['outTime']],
      ['00:10', 370, 330, ['outTime']],
    ],
  );
  const out = new ExcelJS.Workbook();
  await out.xlsx.load(await exportWorkbook(bytes, model.documents));
  const s = out.worksheets[0];
  assert.equal(excelTime(cellValue(s.getCell('E6'))), '00:10');
  assert.equal(excelTime(cellValue(s.getCell('H7'))), '00:10');
  assert.equal(excelTime(cellValue(s.getCell('H8'))), '23:30');
  assert.equal(excelTime(cellValue(s.getCell('E9'))), '22:30');
  assert.doesNotMatch(s.getCell('F6').formula || '', /#REF!/i);
  assert.equal(excelTime(cellValue(s.getCell('F6'))), '06:10');
  assert.equal(cellValue(s.getCell('J7')), Math.round((70 * 20000) / 60));
  const noPunch = reconcileDocuments([doc], { ...snapshot, days: {} });
  assert.equal(noPunch.documents[0].rows[0].status, 'invalid');
  assert.equal(noPunch.documents[0].rows[0].minutes, null);
  const manual = reconcileDocuments([doc], snapshot, {
    [doc.rows[0].id]: { outTime: '00:00' },
  });
  assert.equal(manual.documents[0].rows[0].minutes, 360);
  assert.deepEqual(manual.documents[0].rows[0].appFilled, []);
});
test('arbitrary non-time punches are repaired individually, preserving valid CAPS and adjusted payroll clocks', async () => {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await sampleWorkbook());
  const sheet = book.worksheets[0];
  const clocks = [
    ['NO DATA', '23:50', '미기록', '23:30'],
    ['18:00', '--', '18:00', { formula: '"UNKNOWN"', result: 'UNKNOWN' }],
    [{ error: '#VALUE!' }, '미입력', '19:30', '???'],
    ['6:30 PM', '00:00', '오후 6:30', '00:00'],
    ['오류', '23:59', '오류', '23:59'],
    ['18:00', '23:50', 'not recorded', '23:50'],
  ];
  clocks.forEach((values, i) =>
    ['D', 'E', 'G', 'H'].forEach((col, j) => {
      sheet.getCell(col + (6 + i)).value = values[j];
    }),
  );
  const bytes = await book.xlsx.writeBuffer();
  const [doc] = await parseWorkbook(bytes, 'test.xlsx', 's');
  const person = { key: 'user:fixture', name: doc.employeeName };
  const snapshot = {
    people: [person],
    workDate: '2026-02-28',
    days: Object.fromEntries(
      doc.rows
        .slice(0, clocks.length)
        .map((r, i) => [
          r.date,
          {
            entries: [
              {
                ...person,
                punch:
                  i === 4
                    ? { inTime: 'unknown' }
                    : { inTime: '18:02', outTime: '00:10' },
              },
            ],
          },
        ]),
    ),
  };
  const reconcile = (edits = {}) =>
    reconcileDocuments([doc], snapshot, edits).documents;
  const [result] = reconcile();
  assert.deepEqual(
    result.rows
      .slice(0, 6)
      .map((r) => [r.inTime, r.outTime, r.payIn, r.payOut, r.appFilled]),
    [
      ['18:02', '23:50', '18:02', '23:30', ['inTime']],
      ['18:00', '00:10', '18:00', '00:10', ['outTime']],
      ['18:02', '00:10', '19:30', '00:10', ['inTime', 'outTime']],
      ['18:30', '00:00', '18:30', '00:00', []],
      ['오류', '23:59', '오류', '23:59', []],
      ['18:00', '23:50', '18:00', '23:50', []],
    ],
  );
  assert.equal(result.rows[4].status, 'invalid');
  assert.equal(result.rows[4].missingIn, true);
  assert.equal(result.rows[4].amount, null);
  assert.equal(result.rows[5].changed, true);
  const edited = reconcile({ [doc.rows[4].id]: { inTime: '18:17' } });
  const [reopened] = await parseWorkbook(
    await exportWorkbook(bytes, edited),
    'saved.xlsx',
    's',
  );
  assert.deepEqual(
    reopened.rows
      .slice(0, 6)
      .map((r) => [r.inTime, r.outTime, r.payIn, r.payOut]),
    edited[0].rows
      .slice(0, 6)
      .map((r) => [r.inTime, r.outTime, r.payIn, r.payOut]),
  );
});

function fixture(role = 'employee', additionalRoles = []) {
  const user = { id: 'u', name: '가상', role, additionalRoles };
  const shift = newShift(start);
  const store = {
    users: [user, manager],
    shift,
    archives: [],
    workCalendar: {
      days: { [date]: { entries: [{ id: 'cal', userId: user.id }] } },
      closedDates: {},
    },
  };
  if (role === 'employee')
    shift.employees.push({
      id: 'row',
      userId: user.id,
      name: user.name,
      role,
      attendance: 'pending',
      blockedTables: [],
    });
  return {
    user,
    store,
    punch: (command, at) =>
      punchOwnAttendance(
        store,
        user,
        {
          shiftId: shift.id,
          revision: ownAttendance(store, user)?.revision,
          command,
        },
        at,
      ),
  };
}

test('self checkout cancellation preserves one continuous punch across midnight and rejects stale requests', () => {
  const { user, store, punch } = fixture();
  const employee = punch('in', start);
  punch('out', start + 60000);
  const stale = { shiftId: store.shift.id, revision: 2, command: 'resume' };
  punch('resume', start + 120000);
  assert.throws(() => punchOwnAttendance(store, user, stale, start + 120001));
  punch('out', end);
  assert.equal(employee.attendanceEntries.length, 1);
  assert.equal(employee.attendanceEntries[0].inAt, start);
  assert.deepEqual(payrollPunches(store)[date]['user:u'], {
    inTime: '18:03',
    outTime: '00:08',
  });
  assert.equal(ownAttendance(store, { id: 'other', role: 'employee' }), null);
});

test('scheduled support staff punch without entering assignments; automatic closure is never payroll checkout', () => {
  for (const [role, roles] of [
    ['male_staff', []],
    ['developer', ['male_staff']],
  ]) {
    const { user, store, punch } = fixture(role, roles);
    punch('in', start);
    assert.equal(store.shift.employees.length, 0);
    assert.deepEqual(store.shift.waiting, []);
    assert.equal(ownAttendance(store, { ...user, role: 'tablet' }), null);
    finishShift(store, manager, store.shift.id, end);
    assert.equal(ownAttendance(store, user), null);
    for (let n = 0; n < 31; n++)
      archiveWorkShift(store, newShift(end + (n + 1) * 86400000));
    assert.deepEqual(payrollPunches(store)[date]['user:u'], {
      inTime: '18:03',
      outTime: '',
    });
  }
});

test('only missing scheduled fields fill, adjusted pay clocks survive, manual overrides and duplicates win', () => {
  const { store, punch } = fixture();
  punch('in', start);
  punch('out', end);
  const snapshot = officeSnapshot(store, manager, end);
  const row = {
    id: 'r',
    date,
    sourceRow: 8,
    inTime: '18:00',
    outTime: '',
    payIn: '23:00',
    payOut: '',
    note: '',
  };
  const doc = {
    id: 'd',
    employeeName: '가상',
    recognized: true,
    hourlyRate: 12000,
    rows: [row],
  };
  const result = (docs = [doc], snap = snapshot, edits = {}) =>
    reconcileDocuments(docs, snap, edits).documents[0].rows[0];
  const filled = result();
  assert.deepEqual(
    [
      filled.inTime,
      filled.outTime,
      filled.minutes,
      filled.payMinutes,
      filled.amount,
    ],
    ['18:00', '00:08', 368, 68, 13600],
  );
  assert.deepEqual(filled.appFilled, ['outTime']);
  assert.equal(result([doc], snapshot, { r: { outTime: '' } }).outTime, '');
  assert.equal(result([doc], { ...snapshot, days: {} }).outTime, '');
  assert.equal(
    result([doc], { ...snapshot, workDate: '2026-09-30' }).outTime,
    '',
  );
  assert.equal(result([doc, { ...doc, id: 'second' }]).outTime, '');
  assert.equal(result([{ ...doc, employeeName: '미연결' }]).outTime, '');
});
