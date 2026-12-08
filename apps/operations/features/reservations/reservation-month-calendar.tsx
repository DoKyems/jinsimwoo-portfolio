'use client';
import { useState, useMemo, useRef } from 'react';
import { ChevronLeft, ChevronRight, X, Plus } from 'lucide-react';
import { DialogClose, DialogTitle } from '@/components/ui/dialog';
import {
  reservationMonthDays,
  shiftReservationMonth,
} from '@/domain/reservations/reservation-calendar.mjs';

export default function ReservationMonthCalendar({
  value,
  today,
  counts,
  guests,
  overview,
  onSelect,
  onCreate,
}: {
  value: string;
  today: string;
  counts: Record<string, number>;
  guests: Record<string, number>;
  overview: boolean;
  onSelect: (date: string) => void;
  onCreate?: (date: string) => void;
}) {
  const [month, setMonth] = useState((value || today).slice(0, 7));
  const [selected, setSelected] = useState(value || today);
  const lastActivation = useRef<{ day: string; at: number } | null>(null);
  const pointerType = useRef('');
  const days = useMemo(() => reservationMonthDays(month), [month]);
  const monthCount = Object.entries(counts).reduce(
    (n, [key, count]) => n + (key.startsWith(month) ? count : 0),
    0,
  );
  const monthGuests = Object.entries(guests).reduce(
    (n, [key, count]) => n + (key.startsWith(month) ? count : 0),
    0,
  );
  const move = (delta: number) => {
    lastActivation.current = null;
    const next = shiftReservationMonth(month, delta);
    setMonth(next);
    setSelected(next + '-01');
  };
  return (
    <>
      <header className="reservation-month-header">
        <DialogTitle>{overview ? '예약 현황' : '예약 날짜'}</DialogTitle>
        <div className="reservation-month-actions">
          <button
            type="button"
            className="text-button"
            onClick={() => {
              lastActivation.current = null;
              setMonth(today.slice(0, 7));
              setSelected(today);
            }}
          >
            오늘
          </button>
          <DialogClose className="icon-btn" aria-label="캘린더 닫기">
            <X size={22} />
          </DialogClose>
        </div>
      </header>
      <div className="reservation-month-toolbar">
        <button
          type="button"
          className="icon-btn"
          aria-label="이전 달"
          onClick={() => move(-1)}
        >
          <ChevronLeft />
        </button>
        <h2 aria-live="polite">
          {Number(month.slice(0, 4))}년 {Number(month.slice(5))}월
        </h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="다음 달"
          onClick={() => move(1)}
        >
          <ChevronRight />
        </button>
      </div>
      {monthCount > 0 && (
        <div className="reservation-month-summary">
          예약 <b>{monthCount}건</b>
          <span>·</span>인원 <b>{monthGuests}명</b>
        </div>
      )}
      <div className="reservation-month-weekdays" aria-hidden="true">
        {['일', '월', '화', '수', '목', '금', '토'].map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div
        className="reservation-month-days"
        style={{ gridTemplateRows: `repeat(${days.length / 7},minmax(0,1fr))` }}
        aria-label="날짜별 예약 현황"
      >
        {days.map((day: string, index: number) => (
          <button
            type="button"
            key={day}
            className={`reservation-month-day ${day.startsWith(month) ? '' : 'outside'} ${selected === day ? 'selected' : ''} ${index % 7 === 0 ? 'sunday' : index % 7 === 6 ? 'saturday' : ''}`}
            aria-pressed={selected === day}
            aria-current={day === today ? 'date' : undefined}
            aria-label={
              counts[day] > 0
                ? `${day} 예약 ${counts[day]}건 인원 ${guests[day] || 0}명`
                : `${day} 예약 없음`
            }
            onPointerDown={(event) => {
              pointerType.current = event.pointerType;
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                lastActivation.current = null;
                onSelect(day);
              }
            }}
            onClick={(event) => {
              setSelected(day);
              // Count completed taps, not pointer-downs: a scroll must not
              // open a day. Native touch dblclick is inconsistent on iOS.
              const previous = lastActivation.current;
              if (
                !overview ||
                (event.detail === 0 && pointerType.current !== 'touch') ||
                (previous?.day === day &&
                  (event.timeStamp - previous.at <= 500 ||
                    (pointerType.current === 'mouse' && event.detail === 2)))
              ) {
                lastActivation.current = null;
                onSelect(day);
              } else {
                lastActivation.current = { day, at: event.timeStamp };
              }
            }}
          >
            <strong className={day === today ? 'is-today' : ''}>
              {Number(day.slice(8))}
            </strong>
            {counts[day] > 0 && (
              <>
                <span className="reservation-month-count has-bookings">
                  <span>예약 </span>
                  {counts[day]}건
                </span>
                <span className="reservation-month-guests">
                  <span>인원 </span>
                  {guests[day] || 0}명
                </span>
              </>
            )}
          </button>
        ))}
      </div>
      <footer className="reservation-month-footer">
        <div className="reservation-month-selected">
          <strong>
            {Number(selected.slice(5, 7))}월 {Number(selected.slice(8))}일
          </strong>
          {counts[selected] > 0 && (
            <span>
              예약 {counts[selected]}건 · 인원 {guests[selected] || 0}명
            </span>
          )}
        </div>
        {(!overview || onCreate) && (
          <div className={!overview && onCreate ? 'form-two' : ''}>
            {!overview && (
              <button
                type="button"
                className={onCreate ? 'secondary wide' : 'primary wide'}
                onClick={() => onSelect(selected)}
              >
                날짜 선택
              </button>
            )}
            {onCreate && (
              <button
                type="button"
                className="primary wide"
                onClick={() => onCreate(selected)}
              >
                <Plus size={18} /> 예약 추가
              </button>
            )}
          </div>
        )}
      </footer>
    </>
  );
}
