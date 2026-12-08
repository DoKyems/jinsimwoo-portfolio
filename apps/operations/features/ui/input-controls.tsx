'use client';
import {
  useLayoutEffect,
  useRef,
  useState,
  type InputHTMLAttributes,
} from 'react';
import { Eye, EyeOff, X } from 'lucide-react';
import { editPhoneInput, formatPhoneInput } from '@/domain/platform/phone-input.mjs';

export function PhoneInput({
  value,
  onValueChange,
  readOnly,
  disabled,
  ...props
}: Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type'
> & { value: string; onValueChange: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null),
    caret = useRef<number | null>(null);
  const display = formatPhoneInput(value, String(value).endsWith('-'));
  useLayoutEffect(() => {
    if (caret.current !== null && document.activeElement === input.current) {
      input.current?.setSelectionRange(caret.current, caret.current);
      caret.current = null;
    }
  }, [value]);
  return (
    <span className="input-control">
      <input
        {...props}
        ref={input}
        type="tel"
        inputMode="numeric"
        autoComplete={props.autoComplete ?? 'tel'}
        maxLength={24}
        readOnly={readOnly}
        disabled={disabled}
        value={display}
        onChange={(e) => {
          const edit = editPhoneInput(
            display,
            e.target.value,
            e.target.selectionStart ?? e.target.value.length,
            (e.nativeEvent as InputEvent).inputType || '',
          );
          caret.current = edit.caret;
          onValueChange(edit.value);
        }}
        onBlur={(e) => {
          onValueChange(formatPhoneInput(e.target.value, false));
          props.onBlur?.(e);
        }}
      />
      {!!value && !readOnly && !disabled && (
        <button
          type="button"
          className="input-action"
          aria-label="전화번호 지우기"
          onClick={() => {
            onValueChange('');
            input.current?.focus();
          }}
        >
          <X size={18} />
        </button>
      )}
    </span>
  );
}
export function PasswordInput(
  props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>,
) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="input-control">
      <input
        {...props}
        type={visible ? 'text' : 'password'}
        autoCapitalize="none"
        spellCheck={false}
      />
      <button
        type="button"
        className="input-action"
        aria-label={visible ? '비밀번호 숨기기' : '비밀번호 보기'}
        aria-pressed={visible}
        disabled={props.disabled}
        onClick={() => setVisible(!visible)}
      >
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </span>
  );
}
