import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { canAccessOffice, officeSnapshot } from '../../domain/office/office-access.mjs';
import {
  normalizeTime,
  workedMinutes,
  inspectRow,
  reconcileDocuments,
} from '../../domain/office/office-model.mjs';
import {
  sampleWorkbook,
  parseWorkbook,
  exportWorkbook,
  extractFiles,
  excelTime,
  excelDate,
  checkZip,
  zipFiles,
} from '../../domain/office/office-workbook.mjs';

test('payroll explicitly allows only active manager, owner and developer', () => {
  for (const role of ['owner', 'developer', 'manager'])
    assert.equal(canAccessOffice({ role }), true);
  for (const role of [
    'employee',
    'newcomer',
    'male_staff',
    'tablet',
    undefined,
  ])
    assert.equal(canAccessOffice({ role }), false);
  assert.equal(canAccessOffice({ role: 'owner', disabled: true }), false);
  assert.equal(canAccessOffice(null), false);
  assert.throws(() => officeSnapshot({}, { role: 'male_staff' }));
  const person = {
    id: 'p',
    name: '예제 직원',
    role: 'employee',
    additionalRoles: ['male_staff'],
    phone: 'secret',
    password: 'secret',
  };
  const snapshot = officeSnapshot(
    {
      users: [person],
      workCalendar: {
        days: {
          '2026-02-01': {
            entries: [{ id: 'entry', userId: 'p', plannedStart: '18:00' }],
          },
        },
        closedDates: {},
      },
    },
    { id: 'm', name: '관리자', role: 'manager' },
  );
  assert.equal(snapshot.days['2026-02-01'].entries[0].key, 'user:p');
  assert.deepEqual(snapshot.days['2026-02-01'].entries[0].additionalRoles, [
    'male_staff',
  ]);
  assert.ok(!JSON.stringify(snapshot).includes('secret'));
});

test('empty and midnight cells are distinct; overnight totals and invalid times', () => {
  assert.equal(excelTime(0), '00:00');
  assert.equal(excelTime(null), '');
  assert.equal(workedMinutes('18:01', '00:08'), 367);
  assert.equal(workedMinutes('18:08', '00:00'), 352);
  assert.equal(workedMinutes('', '00:00'), null);
  assert.equal(workedMinutes('18:00', '18:00'), 0);
  assert.equal(normalizeTime('9:03'), '09:03');
  assert.throws(() => normalizeTime('25:00'));
  assert.equal(excelDate('2026/02/30'), null);
  assert.equal(excelDate('2026/02/01'), '2026-02-01');
});

const person = { key: 'user:p', name: '예제 직원' };
const snapshot = {
  workDate: '2026-03-01',
  people: [person],
  days: {
    '2026-02-01': { entries: [{ ...person, plannedStart: '18:00' }] },
    '2026-02-02': { entries: [] },
    '2026-02-03': { entries: [{ ...person, plannedStart: '19:00' }] },
  },
};
test('scheduled blanks, off days, unavailable schedules and future shifts', () => {
  const row = { date: '2026-02-01', inTime: '', outTime: '' };
  assert.equal(
    inspectRow(row, snapshot.days[row.date], person, snapshot.workDate).label,
    '출퇴근 누락',
  );
  assert.equal(
    inspectRow(row, { entries: [] }, person, snapshot.workDate).status,
    'off',
  );
  assert.equal(
    inspectRow(row, undefined, person, snapshot.workDate).status,
    'unknown',
  );
  assert.equal(
    inspectRow({ ...row, outTime: '00:00' }, undefined, null, snapshot.workDate)
      .label,
    '출근 누락',
  );
  assert.equal(
    inspectRow(row, snapshot.days[row.date], person, '2026-01-01').status,
    'future',
  );
  assert.equal(
    inspectRow(
      { ...row, noWork: true },
      snapshot.days[row.date],
      person,
      snapshot.workDate,
    ).status,
    'reviewed',
  );
});

test('name ambiguity requires mapping; missing date rows and files are visible', () => {
  const doc = {
    id: 'doc',
    employeeName: person.name,
    recognized: true,
    rows: [
      {
        id: 'r',
        date: '2026-02-01',
        sourceRow: 6,
        inTime: '',
        outTime: '',
        note: '',
      },
    ],
  };
  const model = reconcileDocuments(
    [doc],
    snapshot,
    {},
    {},
    { from: '2026-02-01', to: '2026-02-03' },
  );
  assert.equal(model.documents[0].rows.length, 2);
  assert.equal(model.documents[0].rows[1].sourceRow, null);
  assert.equal(doc.rows.length, 1, 'source is not mutated');
  const ambiguous = reconcileDocuments([doc], {
    ...snapshot,
    people: [person, { ...person, key: 'user:q' }],
  });
  assert.equal(ambiguous.documents[0].person, null);
  assert.equal(ambiguous.missingPeople.length, 1);
  const duplicate = reconcileDocuments(
    [doc, { ...doc, id: 'second' }],
    snapshot,
  );
  assert.equal(duplicate.documents[0].rows[0].status, 'duplicate');
});

test('photo-shaped merged headers detect actual columns and round-trip an edit', async () => {
  const bytes = await sampleWorkbook();
  const docs = await parseWorkbook(bytes, '예제 직원.xlsx', 'source');
  assert.equal(docs.length, 1);
  assert.equal(docs[0].rows.length, 28);
  assert.deepEqual(
    [
      docs[0].mapping.date,
      docs[0].mapping.clockIn,
      docs[0].mapping.clockOut,
      docs[0].mapping.payIn,
    ],
    [2, 4, 5, 7],
  );
  assert.equal(docs[0].hourlyRate, 20000);
  const unchanged = reconcileDocuments(docs, snapshot).documents;
  assert.deepEqual(
    await exportWorkbook(bytes, unchanged),
    bytes,
    'unmodified export preserves original bytes',
  );
  const row = docs[0].rows[1];
  const edits = {
    [row.id]: { inTime: '18:00', outTime: '00:00', note: '직원 확인' },
    [`rate:${docs[0].id}`]: { value: 21000 },
  };
  const modified = reconcileDocuments(docs, snapshot, edits).documents;
  const output = await exportWorkbook(bytes, modified);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(output);
  const sheet = workbook.worksheets[0];
  assert.equal(excelTime(sheet.getCell('D7').value), '18:00');
  assert.equal(excelTime(sheet.getCell('E7').value), '00:00');
  assert.equal(excelTime(sheet.getCell('G7').value), '18:00');
  assert.equal(excelTime(sheet.getCell('H7').value), '00:00');
  assert.equal(excelTime(sheet.getCell('F7').value.result), '06:00');
  assert.equal(sheet.getCell('J7').value, 126000);
  assert.equal(sheet.getCell('L7').value, '직원 확인');
  assert.equal(sheet.getCell('J2').value, '시급 : 21,000원');
  assert.equal(sheet.getCell('A4').value, '이름');
  assert.equal(sheet.getCell('D4').value, '실 근무시간');
  const total = sheet.getCell('D34').value.result;
  assert.ok(
    (total instanceof Date
      ? (total.getTime() - Date.UTC(1899, 11, 30)) / 86400000
      : total) > 1,
    'totals retain >24 hours',
  );
});

test('ZIP partial failures, nesting, duplicate output names, invalid archives', async () => {
  const valid = await sampleWorkbook();
  const zip = new JSZip();
  zip.file('폴더/예제.xlsx', valid);
  zip.file('오래된.xls', 'not xlsx');
  zip.file('고장.xlsx', 'bad');
  const result = await extractFiles([
    {
      name: '자료.zip',
      bytes: await zip.generateAsync({ type: 'uint8array' }),
    },
  ]);
  assert.equal(result.files.length, 2);
  assert.equal(result.errors.length, 1);
  assert.equal(
    (await parseWorkbook(result.files[0].bytes, result.files[0].name, 'z'))
      .length,
    1,
  );
  await assert.rejects(() =>
    parseWorkbook(result.files[1].bytes, result.files[1].name, 'bad'),
  );
  assert.throws(() => checkZip(new Uint8Array(12)));
  const output = await zipFiles([
    { name: 'same.xlsx', bytes: valid },
    { name: 'same.xlsx', bytes: valid },
  ]);
  assert.deepEqual(Object.keys((await JSZip.loadAsync(output)).files), [
    'same.xlsx',
    'same (2).xlsx',
  ]);
});

test('unknown formula caches clear; missing original rows export a supplement', async () => {
  const bytes = await sampleWorkbook();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  workbook.worksheets[0].getCell('M2').value = { formula: 'J7*2', result: 123 };
  const source = new Uint8Array(await workbook.xlsx.writeBuffer());
  const docs = await parseWorkbook(source, '예제.xlsx', 's');
  const live = {
    ...snapshot,
    days: { ...snapshot.days, '2026-03-01': { entries: [person] } },
  };
  const changed = reconcileDocuments(
    docs,
    live,
    {},
    {},
    { from: '2026-02-01', to: '2026-03-01' },
  ).documents;
  assert.equal(changed[0].rows.at(-1).added, true);
  const output = new ExcelJS.Workbook();
  await output.xlsx.load(await exportWorkbook(source, changed));
  assert.equal(output.worksheets.length, 2);
  assert.equal(output.worksheets[0].getCell('M2').value.result, undefined);
  assert.equal(
    output.worksheets[0].rowCount,
    workbook.worksheets[0].rowCount,
    'original layout not spliced',
  );
});
