'use client';

type Props = {
  'aria-label': string;
  checked: boolean;
  disabled?: boolean;
  className?: string;
  onCheckedChange: (checked: boolean) => void;
};

// WebKit draws the platform switch itself. Other engines keep the same
// checkbox, keyboard behavior, and label hit area with a CSS-drawn track.
function attachPlatformSwitch(input: HTMLInputElement | null) {
  if (input && 'switch' in input) input.setAttribute('switch', '');
}

export function Switch({
  checked,
  disabled,
  className = '',
  onCheckedChange,
  ...label
}: Props) {
  return (
    <label className={`store-switch ${className}`}>
      <input
        {...label}
        ref={attachPlatformSwitch}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onCheckedChange(event.currentTarget.checked)}
      />
      <span aria-hidden="true" className="table-switch-track" />
    </label>
  );
}

export function AttendanceSwitch({ name, present, disabled, onChange }: {
  name: string;
  present: boolean;
  disabled: boolean;
  onChange: () => void;
}) {
  return (
    <Switch
      className="attendance-switch"
      aria-label={`${name} 출근 상태`}
      checked={present}
      disabled={disabled}
      onCheckedChange={onChange}
    />
  );
}
