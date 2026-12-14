// The counter overlays the list, so showing it never changes the scroll range.
export function pillLayout(ends, width, left, reserve) {
  const end = ends.at(-1) ?? 0;
  if (end <= left + width + 1) return { remaining: 0, visible: width };
  const limit = Math.max(0, width - reserve);
  const hidden = ends.findIndex(x => x > left + limit);
  // Start with whole pills. While dragging, reveal the next one continuously.
  const visible = left <= 0 && hidden > 0 ? ends[hidden - 1] : limit;
  return { remaining: ends.length - hidden, visible };
}
