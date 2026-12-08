'use client';
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  useMemo,
  useCallback,
} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Check,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import {
  roleLabels,
  isCalendarMember,
  calendarMemberOrder,
  isMaleStaff,
  userRoleLabel,
} from '@/domain/accounts/access.mjs';
import {
  defaultPlannedStart,
  plannedStartLabel,
} from '@/domain/attendance/planned-start.mjs';
import { calendarPreview } from '@/domain/calendar/calendar-preview.mjs';
import {
  captureDialogScrollAnchor,
  restoreDialogScrollAnchor,
} from '@/domain/platform/dialog-scroll-anchor.mjs';
import {
  calendarDraftWithName,
  isCalendarNameSubmit,
} from '@/domain/calendar/calendar-draft.mjs';
type Entry = {
  id: string;
  userId: string | null;
  name: string;
  role: string;
  additionalRoles?: string[];
  disabled?: boolean;
  plannedStart?: string;
};
type Day = { revision: number; entries: Entry[]; closed?: boolean };
type User = {
  id: string;
  name: string;
  role: string;
  additionalRoles?: string[];
  disabled?: boolean;
};
type Props = {
  days: Record<string, Day>;
  users: User[];
  workDate: string;
  manager: boolean;
  busy: boolean;
  connected: boolean;
  error: string;
  perform: (
    body: Record<string, unknown> & { type: string },
    message?: string,
  ) => Promise<boolean>;
  onEditingChange: (value: boolean) => void;
  onImport: () => void;
};
const dayFormatter = new Intl.DateTimeFormat('ko-KR', {
  month: 'long',
  day: 'numeric',
  weekday: 'long',
  timeZone: 'Asia/Seoul',
});
const dayLabel = (date: string) =>
  dayFormatter.format(new Date(date + 'T12:00:00+09:00'));
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
function PreviewName({ entry }: { entry: Entry }) {
  const start = entry.plannedStart || defaultPlannedStart(entry);
  const badge = plannedStartLabel(start, entry);
  return (
    <span className="calendar-preview-person" title={`예정 출근 ${start}`}>
      {entry.name}
      {badge && <b className="planned-start-badge">{badge}</b>}
    </span>
  );
}
export default function WorkCalendar({
  days,
  users,
  workDate,
  manager,
  busy,
  connected,
  error,
  perform,
  onEditingChange,
  onImport,
}: Props) {
  const [month, setMonth] = useState(workDate.slice(0, 7));
  const [selected, setSelected] = useState(workDate);
  const lastWorkDate = useRef(workDate);
  useEffect(() => {
    const previous = lastWorkDate.current;
    if (previous !== workDate) {
      setSelected((date) => (date === previous ? workDate : date));
      setMonth((value) =>
        value === previous.slice(0, 7) ? workDate.slice(0, 7) : value,
      );
      lastWorkDate.current = workDate;
    }
  }, [workDate]);
  const [draft, setDraft] = useState<{
    date: string;
    revision: number;
    userIds: string[];
    plannedStarts: Record<string, string>;
    guests: Entry[];
  } | null>(null);
  const [query, setQuery] = useState(''),
    [manualName, setManualName] = useState(''),
    [manualRole, setManualRole] = useState('newcomer'),
    [localError, setLocalError] = useState(''),
    [saveStatus, setSaveStatus] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const manualInput = useRef<HTMLInputElement>(null);
  const saving = useRef<false | 'add' | 'close'>(false);
  const pendingScroll =
    useRef<ReturnType<typeof captureDialogScrollAnchor>>(null);
  useLayoutEffect(() => {
    const anchor = pendingScroll.current;
    pendingScroll.current = null;
    restoreDialogScrollAnchor(anchor);
  }, [draft]);
  const { first, weeks, cells } = useMemo(() => {
    const first = new Date(month + '-01T00:00:00Z');
    const totalDays = new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
    ).getUTCDate();
    const weeks = Math.ceil((first.getUTCDay() + totalDays) / 7);
    const cells = Array.from({ length: weeks * 7 }, (_, i) => {
      const d = new Date(first);
      d.setUTCDate(1 - first.getUTCDay() + i);
      const date = dateKey(d);
      return { date, label: dayLabel(date) };
    });
    return { first, weeks, cells };
  }, [month]);
  const current = days[selected],
    disabled = busy || !connected;
  const previewByDate = useMemo(
    () =>
      new Map(
        cells.map(({ date }) => [date, calendarPreview(days[date]?.entries)]),
      ),
    [cells, days],
  );
  const selectedGroups = useMemo(
    () => calendarPreview(current?.entries),
    [current],
  );
  const stale = !!draft && (days[draft.date]?.revision || 0) !== draft.revision;
  const selectableUsers = useMemo(
    () =>
      users
        .filter(
          (u) =>
            isCalendarMember(u) &&
            (!u.disabled || draft?.userIds.includes(u.id)) &&
            u.name.includes(query.trim()),
        )
        .sort(
          (a, b) =>
            calendarMemberOrder(a, b) || a.name.localeCompare(b.name, 'ko'),
        ),
    [users, draft?.userIds, query],
  );
  useEffect(() => {
    onEditingChange(!!draft);
    return () => onEditingChange(false);
  }, [draft, onEditingChange]);
  const shiftMonth = (amount: number) => {
    const next = new Date(first);
    next.setUTCMonth(first.getUTCMonth() + amount);
    setMonth(dateKey(next).slice(0, 7));
    setSelected(dateKey(next));
  };
  const edit = useCallback(
    (date: string) => {
      const day = days[date];
      setQuery('');
      setManualName('');
      setLocalError('');
      setSaveStatus('');
      setDraft({
        date,
        revision: day?.revision || 0,
        plannedStarts: Object.fromEntries(
          (day?.entries || [])
            .filter((e) => e.userId)
            .map((e) => [e.userId!, e.plannedStart || defaultPlannedStart(e)]),
        ),
        userIds: (day?.entries || [])
          .filter((e) => e.userId)
          .map((e) => e.userId!),
        guests: (day?.entries || [])
          .filter((e) => !e.userId)
          .map((e) => ({ ...e })),
      });
    },
    [days],
  );
  const save = async (closeAfterSave: boolean) => {
    if (!draft || disabled || stale || saving.current) return;
    const name = manualName.normalize('NFKC').trim();
    if (!closeAfterSave && !name) return;
    let next = draft;
    try {
      next = calendarDraftWithName(draft, users, name, manualRole);
    } catch (error) {
      setLocalError(
        error instanceof Error ? error.message : '이름을 확인하세요.',
      );
      return;
    }
    const submittedName = manualName;
    saving.current = closeAfterSave ? 'close' : 'add';
    setLocalError('');
    setSaveStatus('');
    try {
      const saved = await perform(
        { type: 'calendar-save', ...next },
        closeAfterSave ? '근무 스케줄 저장' : undefined,
      );
      if (!saved) return;
      // A slow save must not erase the next name being typed.
      setManualName((current) => (current === submittedName ? '' : current));
      if (closeAfterSave) setDraft(null);
      else {
        pendingScroll.current = captureDialogScrollAnchor(manualInput.current);
        setDraft({ ...next, revision: next.revision + 1 });
        setSaveStatus(`${name} 추가 완료`);
      }
    } finally {
      saving.current = false;
    }
  };
  const monthGrid = useMemo(
    () => (
      <div
        className="calendar-month"
        style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}
        role="group"
        aria-label={`${month} 근무 스케줄`}
      >
        {cells.map(({ date, label }, i) => {
          const entries = days[date]?.entries || [];
          const preview = previewByDate.get(date);
          const accessibleLabel = [
            label,
            `${entries.length}명`,
            date === workDate ? '오늘 근무일' : '',
            preview?.male.length
              ? `남직원 ${preview.male.map((entry: Entry) => entry.name).join(', ')}`
              : '',
            preview?.managers.length
              ? `관리자 ${preview.managers.map((entry: Entry) => entry.name).join(', ')}`
              : '',
          ]
            .filter(Boolean)
            .join(', ');
          return (
            <button
              key={date}
              className={
                'calendar-day ' +
                (date === selected ? 'selected ' : '') +
                (date === workDate ? 'today ' : '') +
                (date.slice(0, 7) !== month ? 'outside ' : '') +
                (i % 7 === 0 ? 'sunday' : i % 7 === 6 ? 'saturday' : '')
              }
              aria-pressed={date === selected}
              aria-label={accessibleLabel}
              onClick={() => setSelected(date)}
              onDoubleClick={() => {
                if (manager && date >= workDate) edit(date);
              }}
            >
              <span className="calendar-day-number">
                {Number(date.slice(8))}
              </span>
              {entries.length > 0 && (
                <small className="calendar-day-count">{entries.length}명</small>
              )}
              <div className="calendar-day-names">
                {!!preview?.male.length && (
                  <div
                    className="calendar-preview-group calendar-male"
                    aria-label="남직원"
                  >
                    {preview.male.map((e: Entry) => (
                      <PreviewName key={e.id} entry={e} />
                    ))}
                  </div>
                )}
                {!!preview?.managers.length && (
                  <div
                    className="calendar-preview-group calendar-manager"
                    aria-label="관리자"
                  >
                    {preview.managers.map((e: Entry) => (
                      <PreviewName key={e.id} entry={e} />
                    ))}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    ),
    [
      cells,
      days,
      selected,
      workDate,
      month,
      manager,
      edit,
      previewByDate,
      weeks,
    ],
  );
  return (
    <div className="work-calendar">
      <div className="calendar-toolbar">
        <button
          className="icon-btn"
          aria-label="이전 달"
          onClick={() => shiftMonth(-1)}
        >
          <ChevronLeft />
        </button>
        <h2>
          {Number(month.slice(0, 4))}년 {Number(month.slice(5))}월
        </h2>
        <button
          className="icon-btn"
          aria-label="다음 달"
          onClick={() => shiftMonth(1)}
        >
          <ChevronRight />
        </button>
        <button
          className="text-button"
          onClick={() => {
            setMonth(workDate.slice(0, 7));
            setSelected(workDate);
          }}
        >
          오늘
        </button>
      </div>
      <div className="calendar-weekdays">
        {['일', '월', '화', '수', '목', '금', '토'].map((d, i) => (
          <span
            className={i === 0 ? 'sunday' : i === 6 ? 'saturday' : ''}
            key={d}
          >
            {d}
          </span>
        ))}
      </div>
      {monthGrid}
      <section className="calendar-day-detail">
        <div className="calendar-day-heading">
          <div>
            <strong>{dayLabel(selected)}</strong>
            <span>{current?.entries.length || 0}명</span>
          </div>
          {manager && (
            <button
              className="primary"
              disabled={disabled || selected < workDate}
              onClick={() => edit(selected)}
            >
              <Plus size={16} /> 인원 설정
            </button>
          )}
        </div>
        <div className="calendar-selected-names">
          {current?.entries.length ? (
            [selectedGroups.male, selectedGroups.managers, selectedGroups.staff]
              .filter((group) => group.length)
              .map((group) => (
                <div className="calendar-role-group" key={group[0].id}>
                  {group.map((e: Entry) => (
                    <span
                      className={
                        'calendar-person ' +
                        (isMaleStaff(e) ? 'calendar-male ' : '') +
                        (e.role === 'manager' ? 'calendar-manager ' : '') +
                        (e.disabled ? 'disabled' : '')
                      }
                      key={e.id}
                    >
                      {e.name}
                      {plannedStartLabel(
                        e.plannedStart || defaultPlannedStart(e),
                        e,
                      ) && (
                        <b
                          className="planned-start-badge"
                          title={`예정 출근 ${e.plannedStart || defaultPlannedStart(e)}`}
                        >
                          {plannedStartLabel(
                            e.plannedStart || defaultPlannedStart(e),
                            e,
                          )}
                        </b>
                      )}
                      {isMaleStaff(e) && <small>{userRoleLabel(e)}</small>}
                      {e.role === 'manager' && <small>관리자</small>}
                      {!e.userId && <small>미가입</small>}
                    </span>
                  ))}
                </div>
              ))
          ) : (
            <span className="muted-caption">등록된 근무 인원 없음</span>
          )}
        </div>
        {current?.closed && (
          <p className="calendar-footnote">마무리한 근무일</p>
        )}
      </section>
      {manager && (
        <button
          className="text-button calendar-import"
          onClick={onImport}
          disabled={disabled}
        >
          당일 사진·명단 입력
        </button>
      )}
      <Dialog
        open={manager && !!draft}
        onOpenChange={(open) => {
          if (!open && !busy && !saving.current) setDraft(null);
        }}
      >
        <DialogContent className="product-dialog calendar-editor">
          <DialogTitle>
            {draft ? dayLabel(draft.date) : '근무 인원'}
          </DialogTitle>
          {draft && (
            <>
              <div className="calendar-editor-count">
                <strong>
                  선택 {draft.userIds.length + draft.guests.length}명
                </strong>
                <span>출근은 별도 확인</span>
              </div>
              <div className="calendar-search">
                <Search size={17} aria-hidden="true" />
                <input
                  ref={searchInput}
                  className="input"
                  type="search"
                  aria-label="스케줄 직원 검색"
                  placeholder="이름 검색"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {!!query && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="스케줄 직원 검색 지우기"
                    onClick={() => {
                      setQuery('');
                      searchInput.current?.focus();
                    }}
                  >
                    <X size={17} aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="calendar-user-list">
                {!selectableUsers.length && (
                  <p className="calendar-search-empty" role="status">
                    {query.trim() ? '검색 결과 없음' : '가입 직원 없음'}
                  </p>
                )}
                {selectableUsers.map((u, index) => (
                  <Fragment key={u.id}>
                    {(index === 0 ||
                      isMaleStaff(selectableUsers[index - 1]) !==
                        isMaleStaff(u)) && (
                      <h3 className="calendar-role-heading">
                        {isMaleStaff(u) ? '남직원' : '직원'}
                      </h3>
                    )}
                    <div
                      key={u.id}
                      className={
                        'calendar-user ' +
                        (isMaleStaff(u) ? 'calendar-male ' : '') +
                        (draft.userIds.includes(u.id) ? 'selected' : '')
                      }
                    >
                      <label className="calendar-user-identity">
                        <Checkbox
                          checked={draft.userIds.includes(u.id)}
                          disabled={disabled || stale}
                          onCheckedChange={(value) =>
                            setDraft({
                              ...draft,
                              userIds: value
                                ? [...draft.userIds, u.id]
                                : draft.userIds.filter((id) => id !== u.id),
                            })
                          }
                        />
                        <strong>{u.name}</strong>
                        <small>
                          {u.disabled ? '비활성' : userRoleLabel(u)}
                        </small>
                      </label>
                      {draft.userIds.includes(u.id) && (
                        <label className="calendar-start-field">
                          예정 출근
                          <input
                            className="input"
                            type="time"
                            aria-label={u.name + ' 예정 출근시간'}
                            value={
                              draft.plannedStarts[u.id] ||
                              defaultPlannedStart(u)
                            }
                            disabled={disabled || stale}
                            onChange={(e) =>
                              setDraft({
                                ...draft,
                                plannedStarts: {
                                  ...draft.plannedStarts,
                                  [u.id]: e.target.value,
                                },
                              })
                            }
                          />
                        </label>
                      )}
                    </div>
                  </Fragment>
                ))}
              </div>
              <div className="calendar-manual-add">
                <label className="field" htmlFor="calendar-new-name">
                  미가입 직원 추가
                </label>
                <div className="calendar-manual-row">
                  <input
                    ref={manualInput}
                    id="calendar-new-name"
                    className="input"
                    placeholder="이름"
                    maxLength={20}
                    value={manualName}
                    readOnly={
                      !connected || stale || (busy && saving.current !== 'add')
                    }
                    onChange={(e) => setManualName(e.target.value)}
                    onKeyDown={(e) => {
                      if (isCalendarNameSubmit(e.nativeEvent)) {
                        e.preventDefault();
                        void save(false);
                      }
                    }}
                  />
                  <select
                    aria-label="추가 직원 등급"
                    className="input"
                    value={manualRole}
                    disabled={disabled || stale}
                    onChange={(e) => setManualRole(e.target.value)}
                  >
                    <option value="newcomer">신입</option>
                    <option value="employee">직원</option>
                  </select>
                  <button
                    type="button"
                    className="secondary"
                    onPointerDown={(event) => {
                      // Keep the mobile keyboard open while adding another name.
                      if (
                        event.button === 0 &&
                        document.activeElement === manualInput.current
                      )
                        event.preventDefault();
                    }}
                    onClick={() => void save(false)}
                    aria-disabled={disabled || stale || !manualName.trim()}
                  >
                    <Plus size={18} />
                    <span>추가</span>
                  </button>
                </div>
                <p className="calendar-add-status" role="status">
                  {saveStatus}
                </p>
              </div>
              {/* Added cards stay below the name field so it never moves. */}
              {!!draft.guests.length && (
                <div className="calendar-guests">
                  {draft.guests.map((e) => (
                    <span key={e.id}>
                      {e.name}
                      <small>
                        {roleLabels[e.role as keyof typeof roleLabels]}
                      </small>
                      <input
                        className="input guest-start"
                        type="time"
                        aria-label={e.name + ' 예정 출근시간'}
                        value={e.plannedStart || defaultPlannedStart(e)}
                        disabled={disabled || stale}
                        onChange={(event) =>
                          setDraft({
                            ...draft,
                            guests: draft.guests.map((g) =>
                              g.id === e.id
                                ? { ...g, plannedStart: event.target.value }
                                : g,
                            ),
                          })
                        }
                      />
                      <button
                        className="icon-btn"
                        aria-label={e.name + ' 스케줄에서 제외'}
                        disabled={disabled || stale}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            guests: draft.guests.filter((g) => g.id !== e.id),
                          })
                        }
                      >
                        <X size={15} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {stale && (
                <p className="error">
                  이 날짜가 변경되었습니다. 닫고 다시 선택하세요.
                </p>
              )}
              {(localError || error) && (
                <p className="error" role="alert">
                  {localError || error}
                </p>
              )}
              <button
                type="button"
                className="primary wide"
                disabled={disabled || stale}
                onClick={() => void save(true)}
              >
                <Check size={17} />
                {busy ? '저장 중' : '저장'}
              </button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
