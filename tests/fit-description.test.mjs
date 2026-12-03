import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitDescription } from '../src/features/feed/fitDescription.mjs';

const atWidth = width => (text, withSuffix) =>
  Math.ceil((Array.from(text).length + (withSuffix ? 16 : 0)) / width);

test('empty, short and exactly two lines do not need a sheet', () => {
  const count = atWidth(20);
  for (const text of ['', 'Монтаж и цвет.', 'м'.repeat(40)]) {
    assert.deepEqual(fitDescription(text, count), { text, truncated: false });
  }
});

test('the description and suffix fill at most two lines at the current width', () => {
  const text = 'Монтаж речи и подбор кадров, затем графика и саунд-дизайн.';
  assert.deepEqual(fitDescription(text, atWidth(22)), {
    text: 'Монтаж речи и подбор кадров,',
    truncated: true,
  });
  assert.deepEqual(fitDescription(text, atWidth(27)), {
    text: 'Монтаж речи и подбор кадров, затем',
    truncated: true,
  });
  assert.deepEqual(fitDescription(text, atWidth(40)), { text, truncated: false });
});

test('a long unbroken word can be truncated without splitting a grapheme', () => {
  const text = 'а'.repeat(23) + '👩‍💻' + 'б'.repeat(40);
  assert.deepEqual(fitDescription(text, atWidth(20)), { text: 'а'.repeat(23), truncated: true });
});
