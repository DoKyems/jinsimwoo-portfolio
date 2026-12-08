'use client';
import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { calendarPreview } from '@/domain/calendar/calendar-preview.mjs';
import { isMaleStaff } from '@/domain/accounts/access.mjs';
import { defaultPlannedStart } from '@/domain/attendance/planned-start.mjs';
import type { OfficePerson, OfficeSnapshot } from './office-types';

type Props = {
  snapshot: OfficeSnapshot;
  date: string;
  personKey?: string;
  availablePeople: Set<string>;
  missingDates: Set<string>;
  busy: boolean;
  onDate: (date: string) => void;
  onPerson: (key: string) => void;
  onRefresh: () => void;
};
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const dayLabel = (date: string) =>
  new Intl.DateTimeFormat('ko-KR', {
    month: 'long',
    day: 'numeric',
    weekday: 'short',
    timeZone: 'UTC',
  }).format(new Date(date + 'T12:00:00Z'));

export default function OfficeSchedule({
  snapshot,
  date,
  personKey,
  availablePeople,
  missingDates,
  busy,
  onDate,
  onPerson,
  onRefresh,
}: Props) {
  const [month, setMonth] = useState(date.slice(0, 7));
  useEffect(() => setMonth(date.slice(0, 7)), [date]);
  const cells = useMemo(() => {
    const first = new Date(month + '-01T12:00:00Z');
    const days = new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
    ).getUTCDate();
    return Array.from(
      { length: Math.ceil((first.getUTCDay() + days) / 7) * 7 },
      (_, i) => {
        const cell = new Date(first);
        cell.setUTCDate(1 - first.getUTCDay() + i);
        return dateKey(cell);
      },
    );
  }, [month]);
  const day = snapshot.days[date];
  const groups = calendarPreview(day?.entries);
  function shiftMonth(offset: number) {
    const next = new Date(month + '-01T12:00:00Z');
    next.setUTCMonth(next.getUTCMonth() + offset);
    onDate(dateKey(next));
  }
  return (
    <aside className="office-schedule" aria-label="진심우 스케줄">
      <header className="office-schedule-heading">
        <h2>근무 스케줄</h2>
        <button
          className="office-icon-button"
          aria-label="진심우 스케줄 새로고침"
          disabled={busy}
          onClick={onRefresh}
        >
          <RefreshCw size={17} />
        </button>
      </header>
      <div className="work-calendar">
        <div className="calendar-toolbar">
          <button
            className="office-icon-button"
            aria-label="이전 달"
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <h3>
            {Number(month.slice(0, 4))}년 {Number(month.slice(5))}월
          </h3>
          <button
            className="office-icon-button"
            aria-label="다음 달"
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight size={18} />
          </button>
          <button
            className="text-button"
            onClick={() => onDate(snapshot.workDate)}
          >
            오늘
          </button>
        </div>
        <div className="calendar-weekdays">
          {['일', '월', '화', '수', '목', '금', '토'].map((label, i) => (
            <span
              className={i === 0 ? 'sunday' : i === 6 ? 'saturday' : ''}
              key={label}
            >
              {label}
            </span>
          ))}
        </div>
        <div className="calendar-month office-schedule-month">
          {cells.map((value, i) => {
            const entry = snapshot.days[value]?.entries.find(
              (person) => person.key === personKey,
            );
            const missing = missingDates.has(value);
            const count = snapshot.days[value]?.entries.length;
            return (
              <button
                key={value}
                className={
                  'calendar-day ' +
                  (value === date ? 'selected ' : '') +
                  (value === snapshot.workDate ? 'today ' : '') +
                  (value.slice(0, 7) !== month ? 'outside ' : '') +
                  (i % 7 === 0 ? 'sunday' : i % 7 === 6 ? 'saturday' : '')
                }
                aria-pressed={value === date}
                aria-label={`${value}, ${count === undefined ? '자료 없음' : count + '명'}${entry ? ', 선택 직원 근무' : ''}${missing ? ', 출퇴근 확인 필요' : ''}`}
                onClick={() => onDate(value)}
              >
                <span className="calendar-day-number">
                  {Number(value.slice(8))}
                </span>
                <small
                  className={
                    'office-schedule-day-state' + (missing ? ' is-missing' : '')
                  }
                >
                  {missing ? '누락' : entry ? '근무' : ''}
                </small>
              </button>
            );
          })}
        </div>
        <section className="calendar-day-detail">
          <div className="calendar-day-heading">
            <strong>{dayLabel(date)}</strong>
            <span>{day ? `${day.entries.length}명` : '자료 없음'}</span>
          </div>
          <div className="calendar-selected-names">
            {[groups.male, groups.managers, groups.staff]
              .filter((group) => group.length)
              .map((group, i) => (
                <div className="calendar-role-group" key={i}>
                  {group.map((person: OfficePerson) => {
                    const contents = (
                      <>
                        <span>{person.name}</span>
                        <time>
                          {person.unscheduled ? '예정 외 근무' : person.plannedStart || defaultPlannedStart(person)}
                        </time>
                      </>
                    );
                    const className =
                      'calendar-person ' +
                      (isMaleStaff(person)
                        ? 'calendar-male '
                        : person.role === 'manager'
                          ? 'calendar-manager '
                          : '') +
                      (person.key === personKey
                        ? 'office-schedule-person-current'
                        : '');
                    return availablePeople.has(person.key) ? (
                      <button
                        className={className}
                        key={person.key}
                        aria-pressed={person.key === personKey}
                        onClick={() => onPerson(person.key)}
                      >
                        {contents}
                      </button>
                    ) : (
                      <span className={className} key={person.key}>
                        {contents}
                      </span>
                    );
                  })}
                </div>
              ))}
            {day && !day.entries.length && (
              <p className="office-schedule-empty">등록된 근무 인원 없음</p>
            )}
            {!day && (
              <p className="office-schedule-empty">등록된 스케줄이 없습니다.</p>
            )}
          </div>
        </section>
      </div>
    </aside>
  );
}
