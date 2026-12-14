import test from 'node:test';
import assert from 'node:assert/strict';
import { pillLayout } from '../src/features/feed/pillLayout.mjs';

test('no reserve when pills fit or the list is empty', () => {
  for (const ends of [[], [80, 150]]) assert.deepEqual(pillLayout(ends, 150, 0, 40), { remaining: 0, visible: 150 });
});
test('counts pills behind the counter and clears it at the end', () => {
  const ends = [70, 145, 210, 290, 360];
  assert.deepEqual(pillLayout(ends, 200, 0, 40), { remaining: 3, visible: 145 });
  assert.equal(pillLayout(ends, 200, 50, 40).remaining, 2);
  assert.equal(pillLayout(ends, 200, 160, 40).remaining, 0);
  assert.equal(pillLayout(ends, 100, 0, 40).remaining, 5);
});

test('fractional author width fits beside the counter at the minimum reserved width', () => {
  const author = 79.625;
  const reserve = 41;
  const width = Math.ceil(author) + reserve;
  assert.deepEqual(pillLayout([author, 150, 220], width, 0, reserve), { remaining: 2, visible: author });
  assert.equal(pillLayout([author], Math.ceil(author), 0, reserve).remaining, 0);
});
