// Capture immediately before a layout change, never before a network request.
export function captureDialogScrollAnchor(field) {
  const element = field?.closest('[data-slot="dialog-body"]');
  if (!element) return null;
  const fieldBounds = field.getBoundingClientRect();
  const bounds = element.getBoundingClientRect();
  // The user may have moved elsewhere while saving; do not pull them back.
  if (fieldBounds.bottom <= bounds.top || fieldBounds.top >= bounds.bottom)
    return null;
  return {
    element,
    field,
    offset: fieldBounds.top - bounds.top + element.scrollTop,
  };
}

export function restoreDialogScrollAnchor(anchor) {
  if (!anchor?.element.isConnected || !anchor.field.isConnected) return;
  const { element, field, offset } = anchor;
  const delta =
    field.getBoundingClientRect().top -
    element.getBoundingClientRect().top +
    element.scrollTop -
    offset;
  // Preserve the user's current scroll and momentum when nothing above moved.
  if (Math.abs(delta) >= 1) element.scrollTop += delta;
}
