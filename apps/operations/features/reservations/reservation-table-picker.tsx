'use client';
import { Check } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { reservationTables } from '@/domain/reservations/reservation-tables.mjs';

const areas = [
  { label: 'Room', ids: [4, 3, 2, 1] },
  { label: 'Hall', ids: [7, 8, 9] },
];

export default function ReservationTablePicker({
  value,
  multiple,
  disabled,
  onSelect,
  onMultipleChange,
}: {
  value: { tableId: number; tableIds?: number[] };
  multiple: boolean;
  disabled: boolean;
  onSelect: (id: number) => void;
  onMultipleChange: (multiple: boolean) => void;
}) {
  const selected = reservationTables(value);
  const displayed = areas
    .flatMap((area) => area.ids)
    .filter((id) => selected.includes(id));
  return (
    <div className="field reservation-table-picker">
      <div className="between">
        <span>테이블</span>
        <strong aria-live="polite">{displayed.join('·')}번 선택</strong>
      </div>
      <label className="reminder-toggle">
        <Checkbox
          checked={multiple}
          disabled={disabled}
          onCheckedChange={(checked) => onMultipleChange(!!checked)}
        />
        <span>여러 테이블 사용</span>
      </label>
      {areas.map((area) => (
        <div className="reservation-table-area" key={area.label}>
          <span className="muted-caption">{area.label}</span>
          <div
            className="reservation-table-choices"
            role="group"
            aria-label={`${area.label} 예약 테이블`}
          >
            {area.ids.map((id) => (
              <button
                type="button"
                key={id}
                disabled={disabled}
                className={
                  'choice ' + (selected.includes(id) ? 'selected' : '')
                }
                aria-pressed={selected.includes(id)}
                aria-label={`${id}번 테이블`}
                onClick={() => onSelect(id)}
              >
                <span>{id}</span>
                <Check
                  size={16}
                  aria-hidden="true"
                  style={{
                    visibility: selected.includes(id) ? 'visible' : 'hidden',
                  }}
                />
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
