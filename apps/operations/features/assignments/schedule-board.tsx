'use client';
import {
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useCallback,
  type CSSProperties,
} from 'react';
import {
  Plus,
  Bell,
  SlidersHorizontal,
  Check,
  Pencil,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { AttendanceSwitch } from '../reservations/store-switch';
import { tableIds } from '@/domain/assignments/rotation.mjs';
import {
  assignmentWarnings,
  editableScheduleCell,
  latestAppliedColumnId,
  locationLabel,
  reviewSchedule,
  scheduleCellEditState,
  scheduleCellEditConflict,
  scheduleTimeEditState,
  scheduleTimeEditConflict,
} from '@/domain/assignments/manual-schedule.mjs';
import { plannedStartLabel } from '@/domain/attendance/planned-start.mjs';

type Value = number | 'keep' | 'wait';
type Employee = {
  id: string;
  userId?: string;
  name: string;
  attendance: string;
  plannedStart?: string;
  role?: string;
};
export type ScheduleColumn = {
  id: string;
  at: number;
  revision: number;
  timeRevision: number;
  status: string;
  entries: Record<string, Value>;
  cellVersions: Record<string, number>;
  appliedEntries: Record<string, Value>;
  appliedAt: number | null;
  appliedScheduledAt?: number;
  appliedBy?: { name: string } | null;
};
type Command = Record<string, unknown> & { type: string };
type Props = {
  onEditingChange: (value: boolean) => void;
  data: {
    user?: { id: string };
    shift: {
      id: string;
      date: string;
      employees: Employee[];
      assignments: Record<string, string[]>;
      tables: { id: number; active: boolean; capacity: number }[];
      statistics: Record<string, { work?: number; rest?: number }>;
    };
    schedule: { columns: ScheduleColumn[]; automatic?: boolean };
    assignmentWarnings?: string[];
    schedulerHealthy: boolean;
  };
  manager: boolean;
  busy: boolean;
  connected: boolean;
  error: string;
  now: number;
  perform: (body: Command, message?: string) => Promise<boolean>;
  onNotify: () => void;
  onAttendance: (employee: Employee) => void;
  selfPunchUnavailable: boolean;
  onRoster: () => void;
  onConfigure: (table: {
    id: number;
    active: boolean;
    capacity: number;
  }) => void;
};
const timeFormatter = new Intl.DateTimeFormat('ko-KR', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Seoul',
});
export const scheduleTime = (at: number) => timeFormatter.format(at);
const localDate = (at: number) =>
  new Date(at + 9 * 3600000).toISOString().slice(0, 10);
const statuses: Record<string, string> = {
  draft: '예정',
  due: '반영 중',
  applied: '적용',
  skipped: '건너뜀',
};

export default function ScheduleBoard({
  data,
  manager,
  busy,
  connected,
  error,
  now,
  perform,
  onEditingChange,
  onNotify,
  onAttendance,
  selfPunchUnavailable,
  onRoster,
  onConfigure,
}: Props) {
  const { shift, schedule } = data;
  const [cell, setCell] = useState<{
    columnId: string;
    at: number;
    employeeId: string;
    name: string;
    cellVersion: number;
    timeRevision: number;
    columnStatus: string;
    latestAppliedColumnId: string | null;
    attendance: string;
    value: Value | null;
  } | null>(null);
  const [timeForm, setTimeForm] = useState<{
    id: string;
    revision: number;
    date: string;
    time: string;
    editing: boolean;
    status: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [tableSettings, setTableSettings] = useState(false);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const columns = schedule?.columns || [];
  const editableShift = useMemo(
    () => ({ ...shift, schedule }),
    [shift, schedule],
  );
  const latestAppliedId = useMemo(
    () => latestAppliedColumnId(editableShift),
    [editableShift],
  );
  const timeLabels = useMemo(
    () =>
      new Map(columns.map((column) => [column.id, scheduleTime(column.at)])),
    [columns],
  );
  const due = columns
    .filter((c) => ['draft', 'due'].includes(c.status) && c.at <= now)
    .at(-1);
  const next = columns.find(
    (c) => ['draft', 'due'].includes(c.status) && c.at > now,
  );
  const columnClass = useCallback(
    (column: ScheduleColumn) =>
      [
        column.status === 'applied'
          ? 'is-applied'
          : due?.id === column.id
            ? 'is-due'
            : '',
        column.id === latestAppliedId ? 'is-live' : '',
      ]
        .filter(Boolean)
        .join(' '),
    [latestAppliedId, due?.id],
  );
  const currentCellColumn = columns.find((c) => c.id === cell?.columnId);
  const lastColumn = columns.at(-1);
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const alignLatest = () => {
      if (followLatest.current)
        scroller.scrollLeft = scroller.scrollWidth - scroller.clientWidth;
    };
    alignLatest();
    const observer = new ResizeObserver(alignLatest);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [shift.id, columns.length, lastColumn?.id, lastColumn?.at]);
  const cellConflict = cell
    ? scheduleCellEditConflict(editableShift, cell)
    : null;
  const staleCell = !!cellConflict;
  const openCell = useCallback(
    (column: ScheduleColumn, employee: Employee) => {
      const nextCell = scheduleCellEditState(
        editableShift,
        column.id,
        employee.id,
      );
      setCell(nextCell);
    },
    [editableShift],
  );
  const cellWarnings = useMemo(() => {
    if (
      cell &&
      currentCellColumn &&
      cell.columnStatus === 'draft' &&
      cell.value !== null
    ) {
      const entries = { ...currentCellColumn.entries };
      if (cell.value === 'keep') delete entries[cell.employeeId];
      else entries[cell.employeeId] = cell.value;
      return reviewSchedule(shift, { ...currentCellColumn, entries }, now)
        .warnings;
    }
    if (
      !cell ||
      cell.columnStatus !== 'applied' ||
      cell.columnId !== latestAppliedId ||
      cell.attendance !== 'present' ||
      cell.value === null ||
      cell.value === 'keep'
    )
      return [];
    const assignments = Object.fromEntries(
      Object.entries(shift.assignments).map(([table, ids]) => [
        table,
        ids.filter((id) => id !== cell.employeeId),
      ]),
    );
    if (cell.value !== 'wait')
      (assignments[cell.value] ??= []).push(cell.employeeId);
    return assignmentWarnings(shift, assignments);
  }, [cell, latestAppliedId, shift, currentCellColumn, now]);
  useEffect(() => {
    onEditingChange(!!(cell || timeForm));
    return () => onEditingChange(false);
  }, [cell, timeForm, onEditingChange]);
  const disabled = busy || !connected;
  const timeConflict = timeForm?.editing
    ? scheduleTimeEditConflict(editableShift, {
        columnId: timeForm.id,
        revision: timeForm.revision,
        status: timeForm.status,
      })
    : null;
  const currentTimeColumn = columns.find(
    (column) => column.id === timeForm?.id,
  );
  const openTime = (c?: ScheduleColumn) => {
    const editing = c ? scheduleTimeEditState(editableShift, c.id) : null;
    if (c && !editing) return;
    setDeleting(false);
    setTimeForm({
      id: editing?.columnId || crypto.randomUUID(),
      revision: editing?.revision || 0,
      date: localDate(editing?.at || now),
      time: scheduleTime(editing?.at || now),
      editing: !!editing,
      status: editing?.status || 'draft',
    });
  };
  const assignmentRows = useMemo(
    () => (
      <tbody>
        {shift.employees.map((employee) => (
          <tr key={employee.id} data-attendance={employee.attendance}>
            <th scope="row" className="schedule-name">
              <strong>
                {employee.name}
                {plannedStartLabel(employee.plannedStart) && (
                  <span
                    className="planned-start-badge"
                    title={`예정 출근 ${employee.plannedStart}`}
                  >
                    {plannedStartLabel(employee.plannedStart)}
                  </span>
                )}
              </strong>
              {(manager || (employee.userId && employee.userId === data.user?.id)) && (
                <AttendanceSwitch
                  name={employee.name}
                  present={employee.attendance === 'present'}
                  disabled={disabled || (employee.userId === data.user?.id && selfPunchUnavailable)}
                  onChange={() => onAttendance(employee)}
                />
              )}
            </th>
            {!columns.length && <td className="schedule-unscheduled" />}
            {columns.map((c) => {
              const applied = c.status === 'applied';
              const value = (applied ? c.appliedEntries : c.entries)[
                employee.id
              ];
              const label =
                applied && value === undefined ? '—' : locationLabel(value);
              return (
                <td key={c.id} className={columnClass(c)}>
                  <button
                    className={
                      'schedule-cell ' +
                      (value === undefined
                        ? 'is-keep'
                        : value === 'wait'
                          ? 'is-wait'
                          : 'is-table')
                    }
                    disabled={!manager || disabled || !editableScheduleCell(c)}
                    aria-label={`${employee.name}, ${timeLabels.get(c.id)}, ${label}${manager ? ', 배정 선택' : ''}`}
                    onClick={() => openCell(c, employee)}
                  >
                    {label}
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
        {!shift.employees.length ? (
          <tr className="schedule-empty-row">
            <td colSpan={1 + Math.max(1, columns.length)}>
              <p className="schedule-empty">
                {manager
                  ? '명단에서 당일 근무 인원을 추가하세요.'
                  : '당일 근무 명단에 등록되면 내 배정이 표시됩니다.'}
              </p>
            </td>
          </tr>
        ) : (
          <tr className="schedule-fill" aria-hidden="true">
            <td className="schedule-name" />
            {columns.length ? (
              columns.map((c) => <td key={c.id} className={columnClass(c)} />)
            ) : (
              <td />
            )}
          </tr>
        )}
      </tbody>
    ),
    [
      shift.employees,
      data.user?.id,
      selfPunchUnavailable,
      columns,
      manager,
      disabled,
      columnClass,
      timeLabels,
      openCell,
      onAttendance,
    ],
  );
  return (
    <div className="schedule-workspace">
      <div className="schedule-topline">
        <span className="muted-caption">
          {manager ? `${shift.employees.length}명` : '내 배정표'}
        </span>
        {manager && (
          <div className="row">
            <button
              type="button"
              className="text-button"
              disabled={disabled}
              onClick={onRoster}
            >
              명단
            </button>
            <button
              className="text-button"
              onClick={onNotify}
              disabled={disabled}
            >
              <Bell size={16} /> 알림
            </button>
            <button
              className="secondary"
              onClick={() => openTime()}
              disabled={disabled}
            >
              <Plus size={17} /> 시간 추가
            </button>
          </div>
        )}
      </div>
      <div className="schedule-status">
        <div className="schedule-status-next">
          <span>{due ? '배정 반영 중' : '다음 배정'}</span>
          <strong>
            {due ? scheduleTime(due.at) : next ? scheduleTime(next.at) : '없음'}
          </strong>
        </div>
      </div>
      <div
        className="schedule-scroll"
        ref={scrollRef}
        onScroll={({ currentTarget: el }) => {
          followLatest.current = el.scrollWidth - el.clientWidth - el.scrollLeft <= 2;
        }}
        tabIndex={0}
        role="region"
        aria-label="직원별 시간 배정표. 가로로 넘겨 다른 시간 확인"
      >
        <table
          className={
            'schedule-table' + (!columns.length ? ' no-time-columns' : '')
          }
          style={
            {
              '--schedule-column-count': Math.max(1, columns.length),
            } as CSSProperties
          }
        >
          <caption className="sr-only">
            직원별 시간 배정. 유지: 적용 시점 위치 유지, 대기:
            휴식.
          </caption>
          <colgroup>
            <col className="schedule-name-column" />
            {!columns.length && <col />}
            {columns.map((column) => (
              <col key={column.id} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="schedule-name" scope="col">
                직원
              </th>
              {!columns.length && (
                <th className="schedule-unscheduled" scope="col">
                  배정 시간
                </th>
              )}
              {columns.map((c) => (
                <th
                  scope="col"
                  key={c.id}
                  data-column-id={c.id}
                  className={columnClass(c)}
                >
                  <button
                    className="schedule-time-button"
                    disabled={!manager || disabled || !editableScheduleCell(c)}
                    onClick={() => openTime(c)}
                    aria-label={`${localDate(c.at)} ${scheduleTime(c.at)} 시간 수정`}
                  >
                    <span>
                      {scheduleTime(c.at)}
                      {manager && <Pencil size={11} aria-hidden="true" />}
                    </span>
                    <small>{localDate(c.at).slice(5)}</small>
                    <em>
                      {c.id === latestAppliedId ? '현재' : statuses[c.status]}
                    </em>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          {assignmentRows}
        </table>
      </div>
      <div className="schedule-details">
        <div className="schedule-footer">
          <p>유지: 교체 시점 위치 유지 · 대기: 휴식</p>
          {manager && (
            <button
              className="text-button"
              onClick={() => setTableSettings(!tableSettings)}
            >
              <SlidersHorizontal size={15} /> 테이블 설정
            </button>
          )}
        </div>
        {manager && tableSettings && (
          <div className="schedule-table-settings">
            {shift.tables.map((t) => (
              <button
                key={t.id}
                className="secondary"
                disabled={disabled}
                onClick={() => onConfigure(t)}
              >
                {t.id}번{' '}
                <small>{t.active ? `${t.capacity}명` : '비활성'}</small>
              </button>
            ))}
          </div>
        )}
        {manager && !!data.assignmentWarnings?.length && (
          <details className="board-warnings">
            <summary>현재 배정 주의 {data.assignmentWarnings.length}건</summary>
            {data.assignmentWarnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </details>
        )}
        {manager && (
          <details
            className="schedule-records"
            onToggle={(event) => setRecordsOpen(event.currentTarget.open)}
          >
            <summary>교체 기록 · 담당 시간</summary>
            {recordsOpen && (
              <div className="stack top-space">
                {columns
                  .filter((c) => c.status === 'applied')
                  .slice()
                  .reverse()
                  .map((c) => (
                    <div className="next-row" key={c.id}>
                      <strong>{scheduleTime(c.at)} 배정</strong>
                      <span className="muted-caption">
                        {c.appliedAt && scheduleTime(c.appliedAt)} 적용 ·{' '}
                        {c.appliedBy?.name || '관리자'}
                      </span>
                    </div>
                  ))}
                <div className="table-scroll">
                  <table className="stats-table">
                    <thead>
                      <tr>
                        <th>직원</th>
                        <th>테이블 담당</th>
                        <th>대기·휴식</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shift.employees.map((e) => (
                        <tr key={e.id}>
                          <td>{e.name}</td>
                          <td>
                            {Math.round(shift.statistics?.[e.id]?.work || 0)}분
                          </td>
                          <td>
                            {Math.round(shift.statistics?.[e.id]?.rest || 0)}분
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="muted-caption">
                  마지막 배정 적용 또는 출퇴근 처리 시점까지의 기록입니다.
                </p>
              </div>
            )}
          </details>
        )}
      </div>
      <Dialog
        open={!!cell}
        onOpenChange={(open) => {
          if (!open && !busy) setCell(null);
        }}
      >
        <DialogContent className="product-dialog">
          <DialogTitle>
            {cell?.name} · {cell && scheduleTime(cell.at)}
          </DialogTitle>
          <DialogDescription>
            {cell?.columnStatus === 'applied'
              ? cell.columnId === latestAppliedId &&
                cell.attendance === 'present'
                ? '저장하면 현재 위치도 변경됩니다.'
                : '이 시간의 배정 기록만 수정합니다.'
              : cell?.columnStatus === 'skipped'
                ? '건너뛴 시간의 배정표만 수정합니다. 현재 위치는 유지됩니다.'
                : '지정 시간에 자동 반영됩니다.'}
          </DialogDescription>
          <div
            className="table-picker"
            role="group"
            aria-label="배정 위치 선택"
          >
            {(
              [
                ...tableIds,
                'wait',
                ...(cell?.columnStatus === 'applied' ? [] : ['keep']),
              ] as Value[]
            ).map((value) => (
              <button
                type="button"
                key={value}
                aria-pressed={cell?.value === value}
                className={
                  'choice ' + (cell?.value === value ? 'selected' : '')
                }
                disabled={disabled || staleCell}
                onClick={() => setCell(cell && { ...cell, value })}
              >
                {cell?.value === value && <Check size={16} />}{' '}
                {locationLabel(value)}
              </button>
            ))}
          </div>
          {!!cellWarnings.length && (
            <div className="info warning" role="status">
              {cellWarnings.map((warning: string) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          )}
          {staleCell && (
            <div className="stack">
              <p className="error" role="alert">
                {cellConflict}
              </p>
              {currentCellColumn && cell && (
                <button
                  type="button"
                  className="secondary wide"
                  disabled={disabled}
                  onClick={() =>
                    setCell(
                      scheduleCellEditState(
                        editableShift,
                        cell.columnId,
                        cell.employeeId,
                      ),
                    )
                  }
                >
                  최신 내용 불러오기
                </button>
              )}
            </div>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button
            className="primary wide"
            disabled={disabled || staleCell || cell?.value == null}
            onClick={async () => {
              if (
                cell &&
                cell.value !== null &&
                (await perform(
                  {
                    type: 'schedule-cell',
                    columnId: cell.columnId,
                    employeeId: cell.employeeId,
                    value: cell.value,
                    cellVersion: cell.cellVersion,
                    timeRevision: cell.timeRevision,
                    columnStatus: cell.columnStatus,
                    latestAppliedColumnId: cell.latestAppliedColumnId,
                    attendance: cell.attendance,
                  },
                  '배정표 저장',
                ))
              )
                setCell(null);
            }}
          >
            {busy ? '저장 중' : '저장'}
          </button>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!timeForm}
        onOpenChange={(open) => {
          if (!open && !busy) setTimeForm(null);
        }}
      >
        <DialogContent className="product-dialog">
          <DialogTitle>
            {timeForm?.editing ? '배정 시간 수정' : '배정 시간 추가'}
          </DialogTitle>
          <DialogDescription>
            {timeForm?.editing &&
            ['applied', 'skipped'].includes(timeForm.status)
              ? '시간 기록만 수정됩니다. 현재 배정은 유지됩니다.'
              : '자정 이후 시간은 다음 날짜로 선택하세요.'}
          </DialogDescription>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!timeForm || timeConflict || disabled) return;
              const fields = new FormData(e.currentTarget);
              const at = Date.parse(
                `${fields.get('date')}T${fields.get('time')}:00+09:00`,
              );
              if (
                await perform(
                  {
                    type: timeForm.editing ? 'schedule-time' : 'schedule-add',
                    id: timeForm.id,
                    columnId: timeForm.id,
                    revision: timeForm.revision,
                    status: timeForm.status,
                    at,
                  },
                  '시간 저장',
                )
              )
                setTimeForm(null);
            }}
          >
            <div className="form-two">
              <label className="field">
                날짜
                <input
                  className="input"
                  type="date"
                  name="date"
                  required
                  value={timeForm?.date || ''}
                  disabled={disabled || !!timeConflict}
                  onChange={(e) =>
                    setTimeForm(
                      timeForm && { ...timeForm, date: e.target.value },
                    )
                  }
                />
              </label>
              <label className="field">
                시간
                <input
                  className="input"
                  type="time"
                  name="time"
                  required
                  value={timeForm?.time || ''}
                  disabled={disabled || !!timeConflict}
                  onChange={(e) =>
                    setTimeForm(
                      timeForm && { ...timeForm, time: e.target.value },
                    )
                  }
                />
              </label>
            </div>
            {timeConflict && (
              <div className="stack">
                <p className="error" role="alert">
                  {timeConflict}
                </p>
                {currentTimeColumn && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => openTime(currentTimeColumn)}
                  >
                    최신 내용 불러오기
                  </button>
                )}
              </div>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button
              className="primary wide"
              disabled={disabled || !!timeConflict}
            >
              {busy ? '저장 중' : timeForm?.editing ? '시간 수정' : '시간 추가'}
            </button>
          </form>
          {timeForm?.editing &&
            timeForm.status === 'draft' &&
            (deleting ? (
              <div className="stack">
                <p className="info warning">
                  이 시간 열과 입력한 배정이 삭제됩니다.
                </p>
                <button
                  className="secondary wide"
                  disabled={disabled || !!timeConflict}
                  onClick={async () => {
                    if (
                      await perform(
                        {
                          type: 'schedule-remove',
                          columnId: timeForm.id,
                          revision: timeForm.revision,
                        },
                        '시간 삭제',
                      )
                    )
                      setTimeForm(null);
                  }}
                >
                  시간 삭제 확인
                </button>
              </div>
            ) : (
              <button
                className="text-button"
                disabled={disabled || !!timeConflict}
                onClick={() => setDeleting(true)}
              >
                시간 삭제
              </button>
            ))}
        </DialogContent>
      </Dialog>
    </div>
  );
}
