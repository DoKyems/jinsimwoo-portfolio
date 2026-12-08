'use client';

import { useState } from 'react';
import { CalendarDays, Clock3, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import ReservationMonthCalendar from './reservation-month-calendar';
const dateFormatter = new Intl.DateTimeFormat('ko-KR', {
  month: 'long',
  day: 'numeric',
  weekday: 'short',
});

const toDate = (value: string) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
};
export const dateLabel = (value: string) =>
  value ? dateFormatter.format(toDate(value)) : '날짜 선택';

export function ReservationDatePicker({
  value,
  today,
  onChange,
  disabled,
  counts = {},
  compact = false,
  guests = {},
  onCreate,
}: {
  value: string;
  today: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  counts?: Record<string, number>;
  compact?: boolean;
  guests?: Record<string, number>;
  onCreate?: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            className={`booking-picker-trigger ${compact ? 'compact' : ''}`}
            aria-label={`예약 날짜 ${dateLabel(value)} · 캘린더 열기`}
          />
        }
      >
        <CalendarDays size={18} />
        <span>{dateLabel(value)}</span>
      </DialogTrigger>
      <DialogContent
        className="reservation-calendar-screen"
        layout="fullscreen"
        showCloseButton={false}
      >
        <ReservationMonthCalendar
          value={value}
          today={today}
          counts={counts}
          guests={guests}
          overview={compact}
          onSelect={(day) => {
            onChange(day);
            setOpen(false);
          }}
          onCreate={
            onCreate
              ? (day) => {
                  setOpen(false);
                  onCreate(day);
                }
              : undefined
          }
        />
      </DialogContent>
    </Dialog>
  );
}

export function ReservationTimePicker({
  value,
  onChange,
  disabled,
  startHour = 16,
  endHour = 23,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  startHour?: number;
  endHour?: number;
}) {
  const [open, setOpen] = useState(false);
  const times = Array.from(
    { length: (endHour - startHour) * 4 + 1 },
    (_, i) =>
      `${String(startHour + Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`,
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            className="booking-picker-trigger"
            aria-label={`예약 시간 ${value || '선택'}`}
          />
        }
      >
        <Clock3 size={18} />
        <span>{value || '시간 선택'}</span>
      </DialogTrigger>
      <DialogContent className="product-dialog booking-time-dialog">
        <DialogTitle>시간 선택</DialogTitle>
        {value && !times.includes(value) && (
          <button
            type="button"
            className="booking-current-time"
            onClick={() => setOpen(false)}
          >
            <Check size={16} />
            현재 예약 {value}
          </button>
        )}
        <fieldset className="booking-time-grid" aria-label="예약 시간 선택">
          {times.map((time) => (
            <Button
              key={time}
              type="button"
              variant={value === time ? 'default' : 'outline'}
              aria-pressed={value === time}
              className="booking-time-option"
              onClick={() => {
                onChange(time);
                setOpen(false);
              }}
            >
              {time}
            </Button>
          ))}
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}
