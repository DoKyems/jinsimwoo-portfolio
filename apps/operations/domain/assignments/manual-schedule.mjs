import {
  assignedTable,
  assignmentId,
  eligible,
  recordTime,
  tableIds,
} from './rotation.mjs';
import { isManager, requireManager, isWorkforceMember } from '../accounts/access.mjs';
import { rosterUser } from '../attendance/workforce.mjs';

export const scheduleColumns = (shift) => shift.schedule?.columns || [];
// Correcting a recorded time must not change which assignment took effect.
const executionTime = (column) => column.appliedScheduledAt ?? column.at;
export const latestAppliedColumnId = (shift) =>
  scheduleColumns(shift)
    .filter((column) => column.status === 'applied')
    .reduce(
      (latest, column) =>
        !latest || executionTime(column) > executionTime(latest)
          ? column
          : latest,
      null,
    )?.id || null;
export const locationLabel = (value) =>
  value === 'keep' || value === undefined
    ? '유지'
    : value === 'wait' || value === null
      ? '대기'
      : `${value}번`;
export const columnStatus = (column, now = Date.now()) =>
  column.status === 'draft' && column.at <= now ? 'due' : column.status;
export const editableScheduleCell = (column) =>
  !!column && ['draft', 'due', 'applied', 'skipped'].includes(column.status);
const storedStatus = (status) => (status === 'due' ? 'draft' : status);

export function scheduleTimeEditState(shift, columnId) {
  const column = scheduleColumns(shift).find((c) => c.id === columnId);
  if (!editableScheduleCell(column)) return null;
  return {
    columnId,
    revision: column.revision,
    at: column.at,
    status: storedStatus(column.status),
  };
}

export function scheduleTimeEditConflict(shift, body) {
  const column = scheduleColumns(shift).find((c) => c.id === body.columnId);
  if (!editableScheduleCell(column))
    return '시간이 삭제되었습니다. 최신 배정표를 확인하세요.';
  if (
    column.revision !== body.revision ||
    (body.status !== undefined && storedStatus(column.status) !== body.status)
  )
    return '배정이 변경됐습니다. 최신 내용을 불러오세요.';
  return null;
}

// Use the same edit snapshot and conflict checks in the picker and on the server.
export function scheduleCellEditState(shift, columnId, employeeId) {
  const column = scheduleColumns(shift).find((c) => c.id === columnId);
  const employee = shift.employees.find((e) => e.id === employeeId);
  if (!editableScheduleCell(column) || !employee) return null;
  const applied = column.status === 'applied';
  return {
    columnId,
    employeeId,
    at: column.at,
    name: employee.name,
    cellVersion: column.cellVersions?.[employeeId] || 0,
    timeRevision: column.timeRevision,
    columnStatus: storedStatus(column.status),
    latestAppliedColumnId: latestAppliedColumnId(shift),
    attendance: employee.attendance,
    value:
      (applied ? column.appliedEntries : column.entries)?.[employeeId] ??
      (applied ? null : 'keep'),
  };
}

export function scheduleCellEditConflict(shift, body) {
  const column = scheduleColumns(shift).find((c) => c.id === body.columnId);
  if (!editableScheduleCell(column))
    return '시간이 삭제되었습니다. 최신 배정표를 확인하세요.';
  if ((body.columnStatus || 'draft') !== storedStatus(column.status))
    return '배정 상태가 변경됐습니다. 최신 내용을 불러오세요.';
  const employee = shift.employees.find((e) => e.id === body.employeeId);
  if (!employee) return '근무 명단에서 제외된 직원입니다.';
  const applied = column.status === 'applied';
  const current = applied && column.id === latestAppliedColumnId(shift);
  // A current-location edit must not silently become a history-only correction.
  // Unrelated later columns and attendance changes do not lock older records.
  if (applied && current !== (column.id === body.latestAppliedColumnId))
    return '최신 배정이 변경됐습니다. 최신 내용을 불러오세요.';
  if (current && body.attendance !== employee.attendance)
    return '출근 상태가 변경됐습니다. 최신 내용을 불러오세요.';
  if (column.timeRevision !== body.timeRevision)
    return '시간이 변경됐습니다. 최신 내용을 불러오세요.';
  if ((column.cellVersions?.[body.employeeId] || 0) !== body.cellVersion)
    return '이 칸을 다른 기기에서 수정했습니다. 최신 내용을 불러오세요.';
  return null;
}
const schedule = (shift) => (shift.schedule ??= { columns: [] });
function columnFor(shift, id) {
  const column = scheduleColumns(shift).find((c) => c.id === id);
  if (!column) throw Error('시간이 삭제되었습니다. 최신 배정표를 확인하세요.');
  return column;
}
function editable(column) {
  if (column.status !== 'draft')
    throw Error('적용하거나 건너뛴 배정은 삭제할 수 없습니다.');
}
function validTime(shift, at, exceptId) {
  if (
    !Number.isSafeInteger(at) ||
    at < Date.UTC(2000, 0, 1) ||
    at >= Date.UTC(2100, 0, 1)
  )
    throw Error('날짜와 시간을 확인하세요.');
  if (scheduleColumns(shift).some((c) => c.id !== exceptId && c.at === at))
    throw Error('같은 시간이 있습니다. 기존 시간 칸을 수정하세요.');
}
export function addScheduleColumn(shift, actor, body, now = Date.now()) {
  requireManager(actor);
  if (typeof body.id !== 'string' || !/^[a-zA-Z0-9-]{8,80}$/.test(body.id))
    throw Error('시간 추가 요청을 다시 시도하세요.');
  const existing = scheduleColumns(shift).find((c) => c.id === body.id);
  if (existing) {
    if (existing.at !== body.at)
      throw Error('이미 저장된 요청입니다. 배정표를 확인하세요.');
    return existing;
  }
  validTime(shift, body.at);
  if (scheduleColumns(shift).length >= 200)
    throw Error('한 근무에 시간은 200개까지 추가할 수 있습니다.');
  const column = {
    id: body.id,
    at: body.at,
    revision: 1,
    timeRevision: 1,
    entries: {},
    cellVersions: {},
    status: 'draft',
    createdAt: now,
    createdBy: actor.id,
    notifiedUserIds: [],
  };
  schedule(shift).columns.push(column);
  schedule(shift).columns.sort((a, b) => a.at - b.at);
  return column;
}
export function editScheduleTime(shift, actor, body, now = Date.now()) {
  requireManager(actor);
  const column = columnFor(shift, body.columnId);
  const conflict = scheduleTimeEditConflict(shift, body);
  if (conflict) throw Error(conflict);
  validTime(shift, body.at, column.id);
  if (column.at === body.at) return;
  const beforeAt = column.at;
  if (column.status === 'applied') column.appliedScheduledAt ??= beforeAt;
  column.at = body.at;
  column.revision++;
  column.timeRevision++;
  if (column.status === 'draft') column.notifiedUserIds = [];
  else {
    shift.events.unshift({
      type: 'schedule-time-correction',
      at: now,
      columnId: column.id,
      beforeAt,
      afterAt: body.at,
      status: column.status,
      currentChanged: false,
      by: { id: actor.id, name: actor.name },
    });
    shift.events = shift.events.slice(0, 200);
  }
  schedule(shift).columns.sort((a, b) => a.at - b.at);
}
export function removeScheduleColumn(shift, actor, body) {
  requireManager(actor);
  const column = columnFor(shift, body.columnId);
  editable(column);
  if (column.revision !== body.revision)
    throw Error('다른 기기에서 수정했습니다. 시간을 다시 선택하세요.');
  schedule(shift).columns = scheduleColumns(shift).filter(
    (c) => c.id !== column.id,
  );
}
export function setScheduleCell(shift, actor, body, now = Date.now()) {
  requireManager(actor);
  applyScheduleCell(shift, actor, body, now);
}
function applyScheduleCell(shift, actor, body, now) {
  const column = columnFor(shift, body.columnId);
  const applied = column.status === 'applied';
  const conflict = scheduleCellEditConflict(shift, body);
  if (conflict) throw Error(conflict);
  const employee = shift.employees.find(
    (e) => e.id === body.employeeId && isWorkforceMember(e),
  );
  if (!employee) throw Error('근무 명단에서 제외된 직원입니다.');
  if (!['keep', 'wait', ...tableIds].includes(body.value))
    throw Error('테이블 번호·대기·유지 중 선택하세요.');
  if (applied && body.value === 'keep')
    throw Error('지난 배정은 테이블 번호 또는 대기를 선택하세요.');
  const version = column.cellVersions[body.employeeId] || 0;
  if (applied) {
    column.appliedEntries ??= {};
    const before = column.appliedEntries[body.employeeId];
    const target = body.value === 'wait' ? null : body.value;
    const currentFrom = assignedTable(shift, body.employeeId);
    const moveCurrent =
      column.id === latestAppliedColumnId(shift) &&
      eligible(shift).some((employee) => employee.id === body.employeeId) &&
      currentFrom !== target;
    if (before === body.value && !moveCurrent) return;
    if (moveCurrent) {
      recordTime(shift, now);
      for (const key of Object.keys(shift.assignments))
        shift.assignments[key] = shift.assignments[key].filter(
          (id) => id !== body.employeeId,
        );
      if (target !== null)
        (shift.assignments[target] ??= []).push(body.employeeId);
      shift.waiting = eligible(shift)
        .filter((employee) => assignedTable(shift, employee.id) === null)
        .map((employee) => employee.id);
      shift.assignmentRevision = (shift.assignmentRevision || 0) + 1;
    }
    column.appliedEntries[body.employeeId] = body.value;
    shift.events.unshift({
      type: 'schedule-record-correction',
      at: now,
      scheduledAt: column.at,
      columnId: column.id,
      employeeId: body.employeeId,
      before: before ?? null,
      after: body.value,
      currentChanged: moveCurrent,
      ...(moveCurrent ? { currentFrom, currentTo: target } : {}),
      by: { id: actor.id, name: actor.name },
    });
    shift.events = shift.events.slice(0, 200);
  } else {
    const before = column.entries[body.employeeId] ?? 'keep';
    if (column.status === 'skipped' && before === body.value) return;
    if (body.value === 'keep') delete column.entries[body.employeeId];
    else column.entries[body.employeeId] = body.value;
    if (column.status === 'skipped') {
      shift.events.unshift({
        type: 'schedule-plan-correction',
        at: now,
        scheduledAt: column.at,
        columnId: column.id,
        employeeId: body.employeeId,
        before,
        after: body.value,
        currentChanged: false,
        by: { id: actor.id, name: actor.name },
      });
      shift.events = shift.events.slice(0, 200);
    }
  }
  column.cellVersions[body.employeeId] = version + 1;
  column.revision++;
}
export function assignmentWarnings(shift, assignments = shift.assignments) {
  const warnings = [];

  for (const table of shift.tables) {
    const ids = assignments[table.id] || [];
    if (ids.length && !table.active)
      warnings.push(`${table.id}번 · 비활성 테이블에 ${ids.length}명 배정`);
    if (ids.length > table.capacity)
      warnings.push(
        `${table.id}번 · 설정 인원 ${table.capacity}명보다 ${ids.length - table.capacity}명 많음`,
      );
    if (
      ids.filter(
        (id) => shift.employees.find((e) => e.id === id)?.role === 'newcomer',
      ).length > 1
    )
      warnings.push(`${table.id}번 · 신입 2명 이상 배정`);
  }
  return warnings;
}
export function assignCheckedInEmployee(
  shift,
  actor,
  employeeId,
  now = Date.now(),
) {
  const column = scheduleColumns(shift).find(
    (c) => c.id === latestAppliedColumnId(shift),
  );
  if (!column) return;
  const value =
    column.appliedEntries?.[employeeId] ?? column.entries[employeeId];
  if (value === undefined || value === 'keep') return;
  applyScheduleCell(
    shift,
    actor,
    {
      columnId: column.id,
      employeeId,
      value,
      columnStatus: 'applied',
      latestAppliedColumnId: column.id,
      attendance: 'present',
      cellVersion: column.cellVersions[employeeId] || 0,
      timeRevision: column.timeRevision,
    },
    now,
  );
}
export function reviewSchedule(shift, column, now = Date.now()) {
  const assignments = Object.fromEntries(tableIds.map((id) => [id, []])),
    waiting = [],
    changes = [];
  for (const employee of eligible(shift)) {
    const from = assignedTable(shift, employee.id);
    const value = column.entries[employee.id];
    const to =
      value === undefined || value === 'keep'
        ? from
        : value === 'wait'
          ? null
          : value;
    if (to === null) waiting.push(employee.id);
    else if (tableIds.includes(to)) assignments[to].push(employee.id);
    else throw Error('배정표의 테이블 번호를 확인하세요.');
    changes.push({
      employeeId: employee.id,
      name: employee.name,
      from,
      to,
      changed: from !== to,
      keep: value === undefined || value === 'keep',
    });
  }
  const excluded = shift.employees
    .filter(
      (e) => e.attendance !== 'present' && column.entries[e.id] !== undefined,
    )
    .map((e) => ({
      employeeId: e.id,
      name: e.name,
      reason: e.attendance === 'left' ? '퇴근' : '미출근',
    }));
  return {
    columnId: column.id,
    at: column.at,
    revision: column.revision,
    reviewKey: `${assignmentId(shift)}:${shift.planRevision || 0}:${column.id}:${column.revision}:${JSON.stringify(
      scheduleColumns(shift)
        .filter((c) => c.status === 'draft' && c.at < column.at)
        .map((c) => [c.id, c.at, c.revision]),
    )}`,
    assignments,
    waiting,
    changes,
    excluded,
    warnings: assignmentWarnings(shift, assignments),
    earlierPendingIds: scheduleColumns(shift)
      .filter((c) => c.status === 'draft' && c.at < column.at)
      .map((c) => c.id),
    ready:
      column.status === 'draft' &&
      column.at <= now &&
      !scheduleColumns(shift).some(
        (c) => c.status === 'draft' && c.at <= now && c.at > column.at,
      ),
  };
}
export function applyLatestSchedule(store, now = Date.now()) {
  const shift = store.shift;
  const column = scheduleColumns(shift)
    .filter(
      (c) => ['draft', 'applied'].includes(c.status) && executionTime(c) <= now,
    )
    .reduce(
      (latest, c) =>
        !latest ||
        executionTime(c) > executionTime(latest) ||
        (executionTime(c) === executionTime(latest) && c.status === 'applied')
          ? c
          : latest,
      null,
    );
  if (!column) return { applied: false };
  // Never let an older late-entered column replace a newer active assignment.
  for (const previous of scheduleColumns(shift)) {
    if (
      previous.id !== column.id &&
      previous.status === 'draft' &&
      previous.at <= executionTime(column)
    ) {
      previous.status = 'skipped';
      previous.skippedByColumnId = column.id;
      previous.revision++;
    }
  }
  if (column.status === 'applied') return { applied: false };
  const review = reviewSchedule(shift, column, now);
  const before = structuredClone(shift.assignments);
  recordTime(shift, now);
  shift.running = true;
  shift.accountedAt = now;
  shift.assignments = review.assignments;
  shift.waiting = review.waiting;
  shift.round++;
  shift.assignmentRevision = (shift.assignmentRevision || 0) + 1;
  shift.nextAt = null;
  shift.remainingMs = null;
  column.status = 'applied';
  column.appliedScheduledAt = column.at;
  column.appliedAt = now;
  column.appliedBy = { id: 'system', name: '자동 반영' };
  column.appliedEntries = Object.fromEntries(
    review.changes.map((c) => [c.employeeId, c.to === null ? 'wait' : c.to]),
  );
  column.revision++;
  for (const [table, ids] of Object.entries(shift.assignments))
    for (const id of ids) {
      const stat = (shift.statistics[id] ??= {
        work: 0,
        rest: 0,
        tables: {},
        visits: {},
      });
      stat.visits[table] = (stat.visits[table] || 0) + 1;
    }
  shift.lastRotation = {
    id: `${shift.id}-${shift.round}`,
    at: now,
    scheduledAt: column.at,
    before,
    after: structuredClone(shift.assignments),
    waiting: [...shift.waiting],
    warnings: review.warnings,
  };
  shift.events.unshift({
    type: 'scheduled-assignment',
    at: now,
    scheduledAt: column.at,
    columnId: column.id,
    round: shift.round,
    assignments: structuredClone(shift.assignments),
    waiting: [...shift.waiting],
    warnings: review.warnings,
    by: column.appliedBy,
  });
  shift.events = shift.events.slice(0, 200);
  return {
    applied: true,
    columnId: column.id,
    warnings: review.warnings,
    excluded: review.excluded,
  };
}
export function scheduleSnapshot(store, actor, now = Date.now()) {
  const manager = isManager(actor);
  const own = store.shift.employees.find(
    (e) => rosterUser(store.users, e)?.id === actor.id,
  );
  const ownValues = (values) =>
    own && values?.[own.id] !== undefined ? { [own.id]: values[own.id] } : {};
  return {
    automatic: true,
    columns: scheduleColumns(store.shift).map((column) => ({
      id: column.id,
      at: column.at,
      revision: column.revision,
      timeRevision: column.timeRevision,
      status: columnStatus(column, now),
      appliedAt: column.appliedAt || null,
      ...(column.status === 'applied'
        ? { appliedScheduledAt: executionTime(column) }
        : {}),
      entries: manager ? column.entries : ownValues(column.entries),
      cellVersions: manager ? column.cellVersions : {},
      appliedEntries: manager
        ? column.appliedEntries || {}
        : ownValues(column.appliedEntries),
      ...(manager
        ? {
            appliedBy: column.appliedBy || null,
          }
        : {}),
    })),
  };
}
export function migrateManualSchedule(store, now = Date.now()) {
  store.migrations ??= {};
  if (store.migrations.manualScheduleV1) return;
  const shift = store.shift;
  recordTime(shift, now);
  schedule(shift);
  // Preserve explicitly saved future assignments when their original time is known.
  if (shift.nextAt != null)
    for (const [round, plan] of Object.entries(shift.plannedRounds || {})) {
      const offset = Number(round) - shift.round;
      if (offset < 1) continue;
      const entries = {};
      for (const [table, ids] of Object.entries(plan.assignments || {}))
        for (const id of ids) entries[id] = Number(table);
      for (const id of plan.waiting || []) entries[id] = 'wait';
      shift.schedule.columns.push({
        id: `migrated-${shift.id}-${round}`,
        at: shift.nextAt + (offset - 1) * shift.intervalMinutes * 60000,
        revision: 1,
        timeRevision: 1,
        entries,
        cellVersions: {},
        status: 'draft',
        createdAt: now,
        createdBy: null,
        notifiedUserIds: [],
      });
    }
  shift.schedule.columns.sort((a, b) => a.at - b.at);
  shift.nextAt = null;
  shift.remainingMs = null;
  shift.plannedRounds = {};
  store.notices = (store.notices || []).filter(
    (n) => n.kind !== 'rotation-manager',
  );
  store.outbox = (store.outbox || []).filter(
    (n) => n.kind !== 'rotation-manager',
  );
  store.migrations.manualScheduleV1 = true;
}
