const graphemes = new Intl.Segmenter('ru', { granularity: 'grapheme' });

export function fitDescription(text, countLines) {
  if (!text || countLines(text, false) <= 2) return { text, truncated: false };

  const offsets = Array.from(graphemes.segment(text), ({ index }) => index);
  let fits = 0;
  let exceeds = offsets.length;
  while (fits + 1 < exceeds) {
    const middle = Math.floor((fits + exceeds) / 2);
    const candidate = text.slice(0, offsets[middle]).trimEnd();
    if (countLines(candidate, true) <= 2) fits = middle;
    else exceeds = middle;
  }

  const end = offsets[fits];
  const prefix = text.slice(0, end).trimEnd();
  const lastSpace = prefix.lastIndexOf(' ');
  // Prefer ending at a word boundary when that still fills the second line.
  if (lastSpace > 0 && !/\s/u.test(text[end]) && !/\s/u.test(text[end - 1])) {
    const words = prefix.slice(0, lastSpace);
    if (countLines(words, true) === 2) return { text: words, truncated: true };
  }
  return { text: prefix, truncated: true };
}
