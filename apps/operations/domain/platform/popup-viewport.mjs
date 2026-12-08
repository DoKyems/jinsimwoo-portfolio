/** Clamp transient Safari viewport offsets after keyboard dismissal/rotation. */
export function popupViewportBounds(layoutWidth, layoutHeight, viewport) {
  const positive = (value, fallback) =>
    Number.isFinite(value) && value > 0 ? value : fallback;
  const layout = {
    width: positive(layoutWidth, positive(viewport?.width, 0)),
    height: positive(layoutHeight, positive(viewport?.height, 0)),
  };
  if (!layout.width || !layout.height) return null;
  const width = Math.min(layout.width, positive(viewport?.width, layout.width));
  const height = Math.min(
    layout.height,
    positive(viewport?.height, layout.height),
  );
  const offset = (value, limit) =>
    Math.min(limit, Math.max(0, Number.isFinite(value) ? value : 0));
  return {
    width,
    height,
    left: offset(viewport?.offsetLeft, layout.width - width),
    top: offset(viewport?.offsetTop, layout.height - height),
  };
}
