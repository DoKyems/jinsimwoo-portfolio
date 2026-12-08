'use client';
import { ko } from 'date-fns/locale';
import { Calendar } from '@/components/ui/calendar';
import type { ComponentProps } from 'react';

export default function BookingCalendar(
  props: ComponentProps<typeof Calendar>,
) {
  return <Calendar {...props} locale={ko} />;
}
