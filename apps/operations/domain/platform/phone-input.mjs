export function phoneDigits(value) {
  const raw = String(value || '').trim();
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+82')) digits = '0' + digits.slice(2);
  else if (digits.startsWith('0082')) digits = '0' + digits.slice(4);
  return digits.slice(0, 11);
}
export function formatPhoneInput(value, trailing = true) {
  const international = String(value || '').trim();
  if (/^\+(?!82)/.test(international))
    return '+' + international.slice(1).replace(/\D/g, '').slice(0, 15);
  const digits = phoneDigits(value);
  const first = digits.startsWith('02') ? 2 : 3;
  const second =
    first === 2
      ? digits.length > 9
        ? 4
        : 3
      : !digits.startsWith('01') && digits.length <= 10
        ? 3
        : 4;
  const groups = [
    digits.slice(0, first),
    digits.slice(first, first + second),
    digits.slice(first + second),
  ];
  let formatted = groups.filter(Boolean).join('-');
  if (trailing && (digits.length === first || digits.length === first + second))
    formatted += '-';
  return formatted;
}
export function editPhoneInput(
  previous,
  raw,
  caret = raw.length,
  inputType = '',
) {
  if (/^\+(?!82)/.test(raw.trim())) {
    const value = formatPhoneInput(raw, false);
    return { value, caret: Math.min(caret, value.length) };
  }
  const deleting = inputType.startsWith('delete');
  let digits = phoneDigits(raw);
  let digitsBefore = raw.slice(0, caret).replace(/\D/g, '').length;
  // Backspacing over a separator removes the preceding digit instead of
  // immediately re-inserting the separator and trapping the cursor.
  if (
    deleting &&
    digits === phoneDigits(previous) &&
    raw.length < previous.length
  ) {
    const index =
      inputType === 'deleteContentForward'
        ? digitsBefore
        : Math.max(0, digitsBefore - 1);
    digits = digits.slice(0, index) + digits.slice(index + 1);
    digitsBefore = index;
  }
  const formatted = formatPhoneInput(digits, !deleting);
  if (caret === raw.length && !deleting)
    return { value: formatted, caret: formatted.length };
  let nextCaret = 0,
    count = 0;
  while (nextCaret < formatted.length && count < digitsBefore) {
    if (/\d/.test(formatted[nextCaret])) count++;
    nextCaret++;
  }
  if (!deleting && formatted[nextCaret] === '-') nextCaret++;
  return { value: formatted, caret: nextCaret };
}
