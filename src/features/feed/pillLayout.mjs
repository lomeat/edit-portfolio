// Reserve the button and its gap only if the full list overflows.
export function hiddenPills(widths, width, gap, buttonWidth) {
  let used = 0;
  let visible = 0;
  for (const size of widths) {
    used += size + (used ? gap : 0);
    if (used > width) return widths.length - visible;
    if (used + gap + buttonWidth <= width) visible++;
  }
  return 0;
}
