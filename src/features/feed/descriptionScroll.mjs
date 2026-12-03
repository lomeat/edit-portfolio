/** A downward drag spends its distance on the text before moving the sheet. */
export function moveDescription(scrollTop, maxScroll, pull, deltaY) {
  const offset = scrollTop - pull - deltaY;
  return {
    scrollTop: Math.min(maxScroll, Math.max(0, offset)),
    pull: Math.max(0, -offset),
  };
}
