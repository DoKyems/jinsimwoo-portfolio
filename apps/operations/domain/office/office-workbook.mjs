import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  validDate,
  workedMinutes,
  timeMinutes,
  durationLabel,
  calculatePay,
  payrollTotals,
} from './office-model.mjs';

export const FILE_LIMIT = 40 * 1024 * 1024;
const EXPANDED_LIMIT = 100 * 1024 * 1024;
const label = (value) => String(value ?? '').replace(/\s+/g, '');
const brokenReference = (formula) =>
  typeof formula === 'string' &&
  /#(?:REF|ERROR)!/i.test(formula.replace(/"(?:[^"]|"")*"/g, ''));
export function cellValue(cell) {
  const value = cell.value;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    if ('formula' in value || 'sharedFormula' in value) {
      const result = value.result;
      // ExcelJS converts nonnumeric formula caches with a time format to Invalid Date.
      if (result instanceof Date && !Number.isFinite(result.getTime()))
        return cell.formula?.includes('#REF!') ? '#REF!' : '#ERROR!';
      return result?.error ?? result ?? null;
    }
    if ('richText' in value)
      return value.richText.map((part) => part.text).join('');
    if ('text' in value) return value.text;
    if ('error' in value) return value.error;
  }
  return value;
}
export function excelDate(value, date1904 = false) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' && value > 20000 && value < 90000) {
    const date = new Date(
      Date.UTC(1899, 11, 30) +
        (Math.floor(value) + (date1904 ? 1462 : 0)) * 86400000,
    );
    return date.toISOString().slice(0, 10);
  }
  const match =
    /^(20\d{2})[./년\-\s]+(\d{1,2})[./월\-\s]+(\d{1,2})(?:일|\s.*)?$/.exec(
      String(value ?? '').trim(),
    );
  if (!match) return null;
  const date = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  return validDate(date) ? date : null;
}
export function excelTime(value) {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date)
    return `${String(value.getUTCHours()).padStart(2, '0')}:${String(value.getUTCMinutes()).padStart(2, '0')}`;
  if (typeof value === 'number' && value >= 0 && Number.isFinite(value)) {
    const minutes = Math.round((value % 1) * 1440) % 1440;
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }
  const text = String(value).trim();
  const match =
    /^(?:(오전|오후)\s*)?(\d{1,2}):([0-5]\d)(?::([0-5]\d))?(?:\s*(am|pm))?$/i.exec(
      text,
    );
  if (!match || (match[1] && match[5])) return text;
  const period = match[1] || match[5]?.toLowerCase();
  let hour = Number(match[2]);
  if (period) {
    if (hour < 1 || hour > 12) return text;
    hour = (hour % 12) + (period === 'pm' || period === '오후' ? 12 : 0);
  }
  const clock = `${String(hour).padStart(2, '0')}:${match[3]}`;
  return timeMinutes(clock) !== null && !(hour === 24 && Number(match[4] || 0))
    ? clock
    : text;
}
export function columnLetter(number) {
  let text = '';
  while (number > 0) {
    number--;
    text = String.fromCharCode(65 + (number % 26)) + text;
    number = Math.floor(number / 26);
  }
  return text;
}

// Validate the central directory before any decompression, including XLSX's own
// nested ZIP. ZIP64/multivolume files are rejected rather than allocating blindly.
export function checkZip(bytes, limit = EXPANDED_LIMIT) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data.byteLength > FILE_LIMIT)
    throw Error('파일은 40MB 이하로 나누어 주세요.');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = -1;
  for (
    let at = data.length - 22;
    at >= Math.max(0, data.length - 65557);
    at--
  ) {
    if (
      view.getUint32(at, true) === 0x06054b50 &&
      at + 22 + view.getUint16(at + 20, true) === data.length
    ) {
      end = at;
      break;
    }
  }
  if (end < 0) throw Error('정상적인 ZIP 또는 XLSX 파일이 아닙니다.');
  const count = view.getUint16(end + 10, true),
    offset = view.getUint32(end + 16, true);
  if (
    view.getUint16(end + 4, true) ||
    view.getUint16(end + 6, true) ||
    count > 3000 ||
    offset === 0xffffffff
  )
    throw Error('분할 압축 또는 너무 큰 압축파일은 지원하지 않습니다.');
  let total = 0,
    at = offset;
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || view.getUint32(at, true) !== 0x02014b50)
      throw Error('압축파일 정보가 손상되었습니다.');
    if (view.getUint16(at + 8, true) & 1)
      throw Error('암호를 해제한 파일을 넣어 주세요.');
    const size = view.getUint32(at + 24, true);
    total += size;
    if (size === 0xffffffff || total > limit)
      throw Error('압축을 푼 크기가 너무 큽니다. 파일을 나누어 주세요.');
    at +=
      46 +
      view.getUint16(at + 28, true) +
      view.getUint16(at + 30, true) +
      view.getUint16(at + 32, true);
  }
  return total;
}

export function detectMapping(sheet) {
  const maxRow = Math.min(sheet.rowCount, 45),
    maxCol = Math.min(sheet.columnCount, 60);
  let best = {
    score: 0,
    dataStart: 1,
    date: 0,
    name: 0,
    clockIn: 0,
    clockOut: 0,
    duration: 0,
    payIn: 0,
    payOut: 0,
    payDuration: 0,
    dayPay: 0,
    note: 0,
  };
  for (let row = 1; row <= maxRow; row++) {
    const found = {
      ...best,
      score: 0,
      dataStart: row + 1,
      date: 0,
      name: 0,
      clockIn: 0,
      clockOut: 0,
      duration: 0,
      payIn: 0,
      payOut: 0,
      payDuration: 0,
      dayPay: 0,
      note: 0,
    };
    const starts = [],
      ends = [],
      durations = [];
    for (let col = 1; col <= maxCol; col++) {
      const text = label(cellValue(sheet.getCell(row, col)));
      const above =
        row > 1 ? label(cellValue(sheet.getCell(row - 1, col))) : '';
      if (['날짜', '근무일', '근무일자', '일자'].includes(text))
        found.date = sheet.getCell(row, col).master.col;
      if (['이름', '성명', '직원명', '사원명'].includes(text)) found.name = col;
      if (['출근시간', '출근', '실출근시간'].includes(text))
        starts.push({
          col,
          actual: above.includes('실근무') || text.includes('실출근'),
        });
      if (['퇴근시간', '퇴근', '실퇴근시간'].includes(text))
        ends.push({
          col,
          actual: above.includes('실근무') || text.includes('실퇴근'),
        });
      if (
        ['근무시간', '실근무시간', '근로시간'].includes(text) &&
        !sheet.getCell(row, col).isMerged
      )
        durations.push(col);
      if (['일급여', '일급', '일급액', '급여'].includes(text))
        found.dayPay = col;
      if (['비고', '메모'].includes(text)) found.note = col;
    }
    found.clockIn = (starts.find((s) => s.actual) || starts[0])?.col || 0;
    found.clockOut = (ends.find((s) => s.actual) || ends[0])?.col || 0;
    found.payIn = starts.find((s) => s.col !== found.clockIn)?.col || 0;
    found.payOut = ends.find((s) => s.col !== found.clockOut)?.col || 0;
    found.duration =
      durations.find(
        (c) => c > found.clockOut && (!found.payIn || c < found.payIn),
      ) || 0;
    found.payDuration = found.payOut
      ? durations.find((c) => c > found.payOut) || 0
      : 0;
    found.score =
      Number(!!found.date) * 3 +
      Number(!!found.clockIn) * 3 +
      Number(!!found.clockOut) * 3;
    if (found.score > best.score) best = found;
  }
  return best;
}

function readRate(sheet) {
  for (let row = 1; row <= Math.min(20, sheet.rowCount); row++) {
    for (let col = 1; col <= Math.min(40, sheet.columnCount); col++) {
      const text = String(cellValue(sheet.getCell(row, col)) ?? '');
      if (!text.includes('시급')) continue;
      const match = text.match(/시급\s*[:：]?\s*([\d,]+)/);
      if (match)
        return {
          value: Number(match[1].replaceAll(',', '')),
          address: sheet.getCell(row, col).address,
          inline: true,
        };
      for (let c = col + 1; c <= col + 3; c++) {
        const cell = sheet.getCell(row, c),
          value = cellValue(cell);
        const amount =
          typeof value === 'number'
            ? value
            : Number(String(value ?? '').replace(/[,원\s]/g, ''));
        if (amount > 0) return { value: amount, address: cell.address };
      }
    }
  }
  return { value: null, address: null };
}

export function validateMapping(mapping, columnCount, rowCount) {
  const keys = [
    'date',
    'name',
    'clockIn',
    'clockOut',
    'duration',
    'payIn',
    'payOut',
    'payDuration',
    'dayPay',
    'note',
  ];
  if (!mapping.date || !mapping.clockIn || !mapping.clockOut)
    throw Error('날짜·출근·퇴근 열을 선택해 주세요.');
  const columns = keys.map((key) => mapping[key] || 0).filter(Boolean);
  if (
    columns.some(
      (col) => !Number.isInteger(col) || col < 1 || col > columnCount,
    )
  )
    throw Error('원본에 있는 열을 선택해 주세요.');
  if (new Set(columns).size !== columns.length)
    throw Error('각 항목은 서로 다른 열로 선택해 주세요.');
  if (
    !Number.isInteger(mapping.dataStart) ||
    mapping.dataStart < 1 ||
    mapping.dataStart > rowCount
  )
    throw Error('첫 데이터 행이 원본 표의 범위를 벗어납니다.');
}

export async function parseWorkbook(bytes, filename, sourceId, mappings = {}) {
  checkZip(bytes);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  if (workbook.worksheets.length > 100)
    throw Error('한 파일의 시트는 100개 이하로 나누어 주세요.');
  const documents = [];
  for (const sheet of workbook.worksheets) {
    if (!sheet.rowCount) continue;
    if (sheet.rowCount > 5000 || sheet.columnCount > 100)
      throw Error(
        '근태표 범위가 너무 큽니다. 5,000행·100열 이하 파일을 사용해 주세요.',
      );
    const sheetId = `${sourceId}:${sheet.id}`,
      custom = mappings[sheetId];
    const mapping = { ...detectMapping(sheet), ...custom };
    if (custom) validateMapping(mapping, sheet.columnCount, sheet.rowCount);
    const recognized = !!(mapping.date && mapping.clockIn && mapping.clockOut);
    const rate = readRate(sheet);
    const preview = [];
    for (let r = 1; r <= Math.min(sheet.rowCount, 12); r++) {
      preview.push(
        Array.from({ length: Math.min(sheet.columnCount, 24) }, (_, c) => {
          const cell = sheet.getCell(r, c + 1),
            value = cellValue(cell);
          if (value instanceof Date) {
            if (cell.numFmt?.includes('[h]'))
              return durationLabel(
                Math.round((value.getTime() - Date.UTC(1899, 11, 30)) / 60000),
              );
            return value.getUTCFullYear() < 1905
              ? excelTime(value)
              : value.toISOString().slice(0, 10);
          }
          return String(value ?? '').slice(0, 100);
        }),
      );
    }
    const common = {
      sourceId,
      filename,
      sheetName: sheet.name,
      sheetId: sheet.id,
      hidden: sheet.state === 'hidden' || sheet.state === 'veryHidden',
      mappingKey: sheetId,
      mapping,
      recognized,
      hourlyRate: rate.value,
      originalRate: rate.value,
      rateAddress: rate.address,
      rateInline: !!rate.inline,
      preview,
      columns: Array.from({ length: sheet.columnCount }, (_, i) => ({
        value: i + 1,
        label: columnLetter(i + 1),
      })),
      warnings: [],
    };
    if (sheet.state !== 'visible')
      common.warnings.push('숨김 시트입니다. 인쇄 선택을 확인하세요.');
    let name =
      custom?.employeeName ||
      filename
        .split('/')
        .at(-1)
        .replace(/\.xlsx$/i, '')
        .replace(
          /급여|시간기록부|근태|출퇴근|내역|\d{4}[-.년]\d{1,2}.*|[_()]/g,
          ' ',
        )
        .trim() ||
      sheet.name;
    const groups = new Map();
    if (recognized)
      for (let r = Math.max(1, mapping.dataStart); r <= sheet.rowCount; r++) {
        const date = excelDate(
          cellValue(sheet.getCell(r, mapping.date)),
          workbook.properties.date1904,
        );
        if (!date || !validDate(date)) continue;
        if (mapping.name) {
          const value = cellValue(sheet.getCell(r, mapping.name));
          if (typeof value === 'string' && value.trim()) name = value.trim();
        }
        const id = `${sheetId}:${name}`;
        if (!groups.has(id))
          groups.set(id, { ...common, id, employeeName: name, rows: [] });
        const inTime = excelTime(cellValue(sheet.getCell(r, mapping.clockIn)));
        const outTime = excelTime(
          cellValue(sheet.getCell(r, mapping.clockOut)),
        );
        const storedNote = mapping.note
          ? String(cellValue(sheet.getCell(r, mapping.note)) ?? '')
          : '';
        const noWork = storedNote.includes(' · 근무 없음 확인');
        const note = storedNote.replace(' · 근무 없음 확인', '');
        const amount = mapping.dayPay
          ? cellValue(sheet.getCell(r, mapping.dayPay))
          : null;
        groups.get(id).rows.push({
          id: `${sheetId}:row:${r}`,
          date,
          sourceRow: r,
          inTime,
          outTime,
          ...(mapping.payIn
            ? { payIn: excelTime(cellValue(sheet.getCell(r, mapping.payIn))) }
            : {}),
          ...(mapping.payOut
            ? { payOut: excelTime(cellValue(sheet.getCell(r, mapping.payOut))) }
            : {}),
          note,
          noWork,
          amount: typeof amount === 'number' ? amount : null,
          original: { inTime, outTime, note },
        });
      }
    if (!groups.size)
      groups.set(sheetId, {
        ...common,
        id: sheetId,
        employeeName: name,
        recognized: false,
        rows: [],
        warnings: [
          ...common.warnings,
          recognized
            ? '읽을 수 있는 날짜 행이 없습니다. 날짜 열과 시작 행을 확인하세요.'
            : '열을 자동 인식하지 못했습니다. 열 연결을 확인해 주세요.',
        ],
      });
    documents.push(...groups.values());
  }
  if (!documents.length) throw Error('내용이 있는 시트가 없습니다.');
  return documents;
}

export async function extractFiles(inputs) {
  const files = [],
    errors = [];
  let totalSize = 0;
  for (const input of inputs) {
    try {
      if (input.bytes.byteLength > FILE_LIMIT)
        throw Error('파일은 40MB 이하로 나누어 주세요.');
      if (/\.xlsx$/i.test(input.name)) files.push(input);
      else if (/\.zip$/i.test(input.name)) {
        checkZip(input.bytes);
        const zip = await JSZip.loadAsync(input.bytes);
        const entries = Object.values(zip.files).filter(
          (f) =>
            !f.dir &&
            !f.name.startsWith('__MACOSX/') &&
            !f.name.split('/').at(-1).startsWith('~$'),
        );
        if (entries.length > 300)
          throw Error('ZIP의 파일은 300개 이하로 나누어 주세요.');
        for (const entry of entries) {
          if (!/\.xlsx$/i.test(entry.name)) {
            errors.push(`${entry.name}: XLSX 파일만 지원합니다.`);
            continue;
          }
          const bytes = await entry.async('uint8array');
          totalSize += bytes.byteLength;
          if (bytes.byteLength > FILE_LIMIT || totalSize > EXPANDED_LIMIT)
            throw Error('압축파일의 엑셀 용량이 너무 큽니다.');
          files.push({ name: entry.name, bytes });
        }
      } else
        throw Error(
          'ZIP 또는 XLSX 파일을 선택해 주세요. XLS는 XLSX로 저장한 뒤 넣어 주세요.',
        );
    } catch (error) {
      errors.push(`${input.name}: ${error.message}`);
    }
  }
  if (files.length > 100) throw Error('한 번에 엑셀 100개까지 열 수 있습니다.');
  if (files.reduce((n, f) => n + f.bytes.byteLength, 0) > EXPANDED_LIMIT)
    throw Error('전체 엑셀 용량이 100MB를 넘습니다. 파일을 나누어 주세요.');
  return { files, errors };
}

function writeValue(cell, value, numFmt) {
  if (cell.isMerged) cell = cell.master;
  const formula = cell.value;
  cell.value =
    formula &&
    typeof formula === 'object' &&
    ('formula' in formula || 'sharedFormula' in formula) &&
    value !== null
      ? { ...formula, result: value }
      : value;
  if (numFmt) cell.numFmt = numFmt;
}
function addStandardSheet(workbook, doc, name) {
  const clean =
    name.replace(/[\[\]*?:/\\]/g, '_').replace(/^'+|'+$/g, '') || '근태표';
  let unique = clean.slice(0, 31),
    suffix = 2;
  while (workbook.getWorksheet(unique))
    unique = `${clean.slice(0, 25)} ${suffix++}`;
  const sheet = workbook.addWorksheet(unique);
  sheet.addRow(['급여 시간 기록부', doc.employeeName]);
  sheet.addRow(['시급', doc.hourlyRate || null]);
  sheet.addRow([
    '이름',
    '날짜',
    '출근시간',
    '퇴근시간',
    '실근무시간',
    '일급여',
    '비고',
  ]);
  for (const row of doc.rows) {
    sheet.addRow([
      doc.employeeName,
      row.date,
      row.inTime,
      row.outTime,
      row.minutes === null ? null : row.minutes / 1440,
      row.amount ?? null,
      row.note + (row.noWork ? ' · 근무 없음 확인' : ''),
    ]);
  }
  sheet.addRow([
    '합계',
    '',
    '',
    '',
    doc.rows.reduce((n, r) => n + (r.minutes || 0), 0) / 1440,
    payrollTotals(doc.rows, doc.hourlyRate).amount,
  ]);
  sheet.columns.forEach((column, index) => {
    column.width = [16, 16, 14, 14, 16, 16, 32][index];
  });
  sheet.getColumn(5).numFmt = '[h]:mm';
  sheet.getColumn(6).numFmt = '#,##0';
  sheet.getRow(3).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 3 }];
  sheet.pageSetup = {
    paperSize: 9,
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };
  return sheet;
}

export async function exportWorkbook(bytes, documents) {
  const changed = documents.some(
    (d) =>
      d.synthetic ||
      d.rows.some((r) => r.changed || r.added) ||
      d.hourlyRate !== d.originalRate,
  );
  if (!changed && bytes) return bytes;
  const workbook = new ExcelJS.Workbook();
  if (bytes) await workbook.xlsx.load(bytes);
  workbook.calcProperties.fullCalcOnLoad = true;
  // Resolve shared formula addresses before replacing individual members of a CAPS range.
  for (const sheet of workbook.worksheets) {
    const clockCells = new Set();
    for (const doc of documents.filter(
      (d) => d.recognized && d.sheetId === sheet.id,
    )) {
      const columns = [
        doc.mapping.clockIn,
        doc.mapping.clockOut,
        doc.mapping.payIn,
        doc.mapping.payOut,
      ].filter(Boolean);
      for (const row of doc.rows)
        if (row.sourceRow)
          for (const col of columns)
            clockCells.add(columnLetter(col) + row.sourceRow);
    }
    const formulas = [];
    sheet.eachRow((row) =>
      row.eachCell((cell) => {
        if (cell.isMerged && cell.master.address !== cell.address) return;
        if (cell.formula) {
          const formula = { formula: cell.formula };
          if (clockCells.has(cell.address)) {
            const cached = cell.result;
            formula.result =
              cached instanceof Date && !Number.isFinite(cached.getTime())
                ? { error: cellValue(cell) }
                : cached;
          }
          formulas.push([cell, formula]);
        }
      }),
    );
    for (const [cell, formula] of formulas) cell.value = formula;
  }
  for (const doc of documents) {
    if (doc.synthetic) {
      addStandardSheet(workbook, doc, doc.employeeName);
      continue;
    }
    if (!doc.recognized) continue;
    const sheet = workbook.getWorksheet(doc.sheetId),
      mapping = doc.mapping;
    if (doc.rateAddress && doc.hourlyRate !== doc.originalRate) {
      if (doc.rateInline)
        sheet.getCell(doc.rateAddress).value =
          `시급 : ${(doc.hourlyRate || 0).toLocaleString('ko-KR')}원`;
      else writeValue(sheet.getCell(doc.rateAddress), doc.hourlyRate, '#,##0');
    }
    for (const row of doc.rows.filter((r) => r.sourceRow)) {
      const r = row.sourceRow;
      if (row.changed) {
        for (const [col, value, start] of [
          [mapping.clockIn, row.inTime, null],
          [mapping.clockOut, row.outTime, row.inTime],
          [mapping.payIn, row.payIn, null],
          [mapping.payOut, row.payOut, row.payIn],
        ]) {
          if (col) {
            const cell = sheet.getCell(r, col);
            if (excelTime(cellValue(cell)) === value) continue;
            const minutes = timeMinutes(value);
            if (value && minutes === null) continue;
            cell.value = value
              ? minutes / 1440 + (start && minutes < timeMinutes(start) ? 1 : 0)
              : null;
            cell.numFmt = 'hh:mm';
          }
        }
        if (
          mapping.note &&
          (row.note !== row.original?.note ||
            row.noWork ||
            String(cellValue(sheet.getCell(r, mapping.note)) || '').includes(
              ' · 근무 없음 확인',
            ))
        )
          sheet.getCell(r, mapping.note).value =
            row.note + (row.noWork ? ' · 근무 없음 확인' : '');
      }
      for (const [col, duration, startCol, endCol] of [
        [mapping.duration, row.minutes, mapping.clockIn, mapping.clockOut],
        [mapping.payDuration, row.payMinutes, mapping.payIn, mapping.payOut],
      ])
        if (col) {
          const cell = sheet.getCell(r, col);
          if (duration == null && !row.changed && cell.formula) continue;
          if (
            row.changed &&
            startCol &&
            endCol &&
            (cell.formula ===
              columnLetter(endCol) + r + '-' + columnLetter(startCol) + r ||
              brokenReference(cell.formula))
          )
            cell.value = {
              formula: `IF(OR(${columnLetter(startCol)}${r}="",${columnLetter(endCol)}${r}=""),0,MOD(${columnLetter(endCol)}${r}-${columnLetter(startCol)}${r},1))`,
            };
          writeValue(cell, duration == null ? null : duration / 1440, '[h]:mm');
        }
      if (mapping.dayPay) {
        const cell = sheet.getCell(r, mapping.dayPay);
        if (
          row.amount == null &&
          !row.changed &&
          doc.hourlyRate === doc.originalRate &&
          cell.formula
        )
          continue;
        if (row.changed && brokenReference(cell.formula)) {
          const durationCol =
            mapping.payDuration ||
            (!mapping.payIn && !mapping.payOut && mapping.duration);
          cell.value =
            durationCol && doc.hourlyRate > 0 && row.amount != null
              ? {
                  formula: `ROUND(${columnLetter(durationCol)}${r}*24*${doc.hourlyRate},0)`,
                }
              : row.amount;
        } else if (
          doc.hourlyRate > 0 &&
          doc.hourlyRate !== doc.originalRate &&
          mapping.payDuration &&
          cell.formula ===
            columnLetter(mapping.payDuration) + r + '*24*' + doc.originalRate
        )
          cell.value = {
            formula:
              columnLetter(mapping.payDuration) + r + '*24*' + doc.hourlyRate,
          };
        writeValue(cell, row.amount, '#,##0');
      }
    }
    const added = doc.rows.filter((r) => !r.sourceRow);
    if (added.length) {
      let name = `${doc.employeeName} 누락 보완`,
        n = 2;
      while (workbook.getWorksheet(name.slice(0, 31)))
        name = `${doc.employeeName.slice(0, 20)} 보완 ${n++}`;
      addStandardSheet(workbook, { ...doc, rows: added }, name);
    }
  }
  // Totals on a shared sheet include every employee group on that sheet.
  for (const sheet of workbook.worksheets) {
    const docs = documents.filter(
      (d) => !d.synthetic && d.sheetId === sheet.id && d.recognized,
    );
    if (!docs.length) continue;
    const rows = docs.flatMap((d) => d.rows.filter((r) => r.sourceRow));
    const minutes = rows.reduce((n, r) => n + (r.minutes || 0), 0);
    const totals = docs.map((doc) =>
      payrollTotals(
        doc.rows.filter((row) => row.sourceRow),
        doc.hourlyRate,
      ),
    );
    const amount = totals.some((total) => total.amount === null)
      ? null
      : totals.reduce((sum, total) => sum + total.amount, 0);
    sheet.eachRow((row) => {
      let kind = null,
        labelEnd = 0;
      row.eachCell((cell) => {
        const text = label(cellValue(cell));
        if (['근무시간합계', '실근무시간합계', '총근무시간'].includes(text)) {
          kind = text === '근무시간합계' ? 'payTime' : 'time';
          labelEnd = Math.max(labelEnd, cell.col);
        }
        if (['급여금액', '급여합계', '총급여'].includes(text)) {
          kind = 'pay';
          labelEnd = Math.max(labelEnd, cell.col);
        }
      });
      if (!kind) return;
      for (let col = labelEnd + 1; col <= sheet.columnCount; col++) {
        const cell = row.getCell(col);
        if (cell.value !== null) {
          writeValue(
            cell,
            kind === 'time'
              ? minutes / 1440
              : kind === 'payTime'
                ? rows.reduce((sum, item) => sum + (item.payMinutes || 0), 0) /
                  1440
                : amount,
            kind === 'pay' ? '#,##0' : '[h]:mm',
          );
          break;
        }
      }
    });
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

export async function sampleWorkbook() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('급여 시간 기록부');
  sheet.mergeCells('A1:L1');
  sheet.getCell('A1').value = '급여 시간 기록부 (가상 예제)';
  sheet.getCell('J2').value = '시급 : 20000원';
  sheet.mergeCells('A4:A5');
  sheet.getCell('A4').value = '이름';
  sheet.mergeCells('B4:C5');
  sheet.getCell('B4').value = '날짜';
  sheet.mergeCells('D4:F4');
  sheet.getCell('D4').value = '실 근무시간';
  sheet.mergeCells('G4:I4');
  sheet.getCell('G4').value = '근무시간';
  for (const [c, value] of [
    [10, '일급여'],
    [11, '근무조'],
    [12, '비고'],
  ]) {
    sheet.mergeCells(4, c, 5, c);
    sheet.getCell(4, c).value = value;
  }
  [
    '출근시간',
    '퇴근시간',
    '근무시간',
    '출근시간',
    '퇴근시간',
    '근무시간',
  ].forEach((v, i) => (sheet.getCell(5, i + 4).value = v));
  for (let i = 0; i < 28; i++) {
    const r = i + 6,
      start = i % 3 === 0 ? '18:00' : '',
      end = i % 6 === 0 ? '00:08' : '';
    sheet.getCell(r, 1).value = '예제 직원';
    sheet.getCell(r, 2).value = `2026/02/${String(i + 1).padStart(2, '0')}`;
    for (const [col, time] of [
      [4, start],
      [5, end],
      [7, start],
      [8, end],
    ])
      if (time) {
        sheet.getCell(r, col).value = timeMinutes(time) / 1440;
        sheet.getCell(r, col).numFmt = 'hh:mm';
      }
    for (const col of [6, 9]) {
      sheet.getCell(r, col).value = {
        formula: `IF(OR(D${r}="",E${r}=""),0,MOD(E${r}-D${r},1))`,
        result: (workedMinutes(start, end) || 0) / 1440,
      };
      sheet.getCell(r, col).numFmt = '[h]:mm';
    }
    sheet.getCell(r, 10).value =
      calculatePay(workedMinutes(start, end), 20000) || 0;
  }
  sheet.mergeCells('A34:C34');
  sheet.getCell('A34').value = '실 근무시간 합계';
  sheet.mergeCells('D34:J34');
  sheet.getCell('D34').value = { formula: 'SUM(F6:F33)', result: 0 };
  sheet.getCell('D34').numFmt = '[h]:mm';
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
export async function zipFiles(files) {
  const zip = new JSZip(),
    used = new Set();
  for (const file of files) {
    let name = file.name
        .replace(/^[\\/]+|\.\.[\\/]|[\u0000-\u001f]/g, '')
        .replace(/\\/g, '/'),
      n = 2;
    const original = name;
    while (used.has(name))
      name = original.replace(/\.xlsx$/i, ` (${n++}).xlsx`);
    used.add(name);
    zip.file(name, file.bytes);
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
