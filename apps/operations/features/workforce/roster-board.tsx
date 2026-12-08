'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AttendanceSwitch } from '../reservations/store-switch';
import { Plus, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { roleLabels, isWorkforceMember } from '@/domain/accounts/access.mjs';
import { plannedStartLabel } from '@/domain/attendance/planned-start.mjs';
type Employee = {
  id: string;
  userId?: string;
  name: string;
  role: string;
  attendance: string;
  plannedStart?: string;
};
type User = { id: string; name: string; role: string; disabled?: boolean };
type Props = {
  users: User[];
  employees: Employee[];
  editable: boolean;
  unavailableSelfId?: string;
  onAdd: (id: string) => void;
  onAttendance: (employee: Employee) => void;
  onConfigure: (employee: Employee) => void;
};
function PagedCards<T>({
  items,
  label,
  height,
  search = '',
  render,
}: {
  items: T[];
  label: string;
  height: number;
  search?: string;
  render: (item: T) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState({
      count: 4,
      columns: 1,
      rowHeight: height,
    }),
    [page, setPage] = useState(0);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const resize = new ResizeObserver(([entry]) => {
      const columns = entry.contentRect.width >= 320 ? 2 : 1;
      const rowHeight = Math.min(
        height,
        Math.max(60, entry.contentRect.height),
      );
      const next = {
        columns,
        rowHeight,
        count:
          Math.max(
            1,
            Math.floor((entry.contentRect.height + 8) / (rowHeight + 8)),
          ) * columns,
      };
      setLayout((previous) =>
        previous.columns === next.columns &&
        previous.rowHeight === next.rowHeight &&
        previous.count === next.count
          ? previous
          : next,
      );
    });
    resize.observe(element);
    return () => resize.disconnect();
  }, [height]);
  const pages = Math.max(1, Math.ceil(items.length / layout.count)),
    current = Math.min(page, pages - 1);
  useEffect(() => setPage(0), [search]);
  return (
    <div className="roster-paged">
      <div
        ref={box}
        className={
          'roster-page-items' +
          (layout.rowHeight < height ? ' compact-cards' : '')
        }
        style={{
          gridTemplateColumns: `repeat(${layout.columns},minmax(0,1fr))`,
          gridAutoRows: layout.rowHeight + 'px',
        }}
      >
        {items
          .slice(current * layout.count, (current + 1) * layout.count)
          .map(render)}
        {!items.length && (
          <p className="roster-empty">
            {search.trim()
              ? '검색 결과 없음'
              : label === '당일 근무'
                ? '근무 인원 없음'
                : '추가할 직원 없음'}
          </p>
        )}
      </div>
      <div className="roster-pagination" aria-label={label + ' 페이지'}>
        <button
          className="icon-btn"
          aria-label={label + ' 이전 페이지'}
          disabled={current === 0}
          onClick={() => setPage(current - 1)}
        >
          <ChevronLeft size={18} />
        </button>
        <span>
          {current + 1} / {pages}
        </span>
        <button
          className="icon-btn"
          aria-label={label + ' 다음 페이지'}
          disabled={current >= pages - 1}
          onClick={() => setPage(current + 1)}
        >
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  );
}
export default function RosterBoard({
  users,
  employees,
  editable,
  unavailableSelfId,
  onAdd,
  onAttendance,
  onConfigure,
}: Props) {
  const [query, setQuery] = useState(''),
    [todayQuery, setTodayQuery] = useState('');
  employees = employees.filter(isWorkforceMember);
  const selected = new Set(employees.map((e) => e.userId));
  const available = users
    .filter(
      (u) =>
        !u.disabled &&
        isWorkforceMember(u) &&
        !selected.has(u.id) &&
        !employees.some((e) => !e.userId && e.name === u.name),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const inactive = (p: Employee) =>
    !!p.userId && !users.some((u) => u.id === p.userId && !u.disabled);
  return (
    <div className="attendance-roster">
      <div className="roster-columns">
        <section className="roster-panel today" aria-label="당일 근무 인원">
          <header>
            <h2>
              당일 근무 <span>{employees.length}</span>
            </h2>
            <p>
              출근 {employees.filter((e) => e.attendance === 'present').length}
              명
            </p>
          </header>
          <label className="roster-search">
            <Search size={15} />
            <input
              type="search"
              placeholder="이름 검색"
              aria-label="당일 근무 이름 검색"
              value={todayQuery}
              onChange={(e) => setTodayQuery(e.target.value)}
            />
          </label>
          <PagedCards
            items={employees.filter((e) => e.name.includes(todayQuery.trim()))}
            label="당일 근무"
            search={todayQuery}
            height={72}
            render={(p) => (
              <article key={p.id} className={'roster-card ' + p.attendance}>
                <button
                  className="roster-card-name"
                  disabled={!editable}
                  aria-label={p.name + ' 근무 상세·명단 제외'}
                  onClick={() => onConfigure(p)}
                >
                  <strong>
                    {p.name}
                    {plannedStartLabel(p.plannedStart) && (
                      <span
                        className="planned-start-badge"
                        title={`예정 출근 ${p.plannedStart}`}
                      >
                        {plannedStartLabel(p.plannedStart)}
                      </span>
                    )}
                  </strong>
                  <span className="roster-card-status">
                    {inactive(p)
                      ? '계정 비활성'
                      : p.attendance === 'present'
                        ? '출근 완료'
                        : p.attendance === 'left'
                          ? '퇴근'
                          : '미출근'}
                  </span>
                </button>
                <AttendanceSwitch
                  name={p.name}
                  present={p.attendance === 'present'}
                  disabled={!editable || inactive(p) || (!!p.userId && p.userId === unavailableSelfId)}
                  onChange={() => onAttendance(p)}
                />
              </article>
            )}
          />
        </section>
        <section className="roster-panel registered" aria-label="가입 직원">
          <header>
            <h2>
              가입 직원 <span>{available.length}</span>
            </h2>
          </header>
          <label className="roster-search">
            <Search size={15} />
            <input
              type="search"
              placeholder="이름 검색"
              aria-label="가입 직원 이름 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <PagedCards
            items={available.filter((u) => u.name.includes(query.trim()))}
            label="가입 직원"
            search={query}
            height={72}
            render={(u) => (
              <button
                key={u.id}
                className="roster-member"
                disabled={!editable}
                aria-label={u.name + ' 당일 근무에 추가'}
                onClick={() => void onAdd(u.id)}
              >
                <span>
                  <strong>{u.name}</strong>
                  <small>{roleLabels[u.role as keyof typeof roleLabels]}</small>
                </span>
                <Plus size={18} />
              </button>
            )}
          />
        </section>
      </div>
    </div>
  );
}
