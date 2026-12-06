type Box = { left: number; top: number; width: number; height: number };

/** Prefer an edge beside the anchor where the whole stack fits. If the
 * viewport cannot fit both, keep the action rows reachable. */
export function placeAnchoredActionPicker(anchor: Box, panel: Pick<Box, 'width' | 'height'>, view: Box) {
  const gap = 6, pad = 8;
  const left = view.left + pad, top = view.top + pad;
  const right = view.left + view.width - pad, bottom = view.top + view.height - pad;
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
  const cx = clamp(anchor.left + anchor.width / 2 - panel.width / 2, left, right - panel.width);
  const cy = clamp(anchor.top + anchor.height / 2 - panel.height / 2, top, bottom - panel.height);
  const above = anchor.top - gap - panel.height, below = anchor.top + anchor.height + gap;
  const before = anchor.left - gap - panel.width, after = anchor.left + anchor.width + gap;
  // Action stacks open downward on the top half, upward on the bottom.
  const preferBelow = anchor.top + anchor.height / 2 <= view.top + view.height / 2;
  if (preferBelow && below + panel.height <= bottom) return { left: cx, top: Math.max(below, top) };
  if (above >= top) return { left: cx, top: Math.min(above, bottom - panel.height) };
  if (below + panel.height <= bottom) return { left: cx, top: Math.max(below, top) };
  if (after + panel.width <= right) return { left: Math.max(after, left), top: cy };
  if (before >= left) return { left: Math.min(before, right - panel.width), top: cy };
  return { left: cx, top: clamp(preferBelow ? below : above, top, bottom - panel.height) };
}
