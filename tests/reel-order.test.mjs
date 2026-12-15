import test from 'node:test';
import assert from 'node:assert/strict';
import { orderReels } from '../src/data/reel-order.mjs';
import { startWithReel } from '../src/data/reel-links.mjs';

const now = Date.parse('2026-12-15T12:00:00Z');
const at = days => new Date(now - days * 86400000).toISOString();
const input = Object.freeze([
  { id: 'old', addedAt: at(7.01) }, { id: 'p', pinned: true, addedAt: at(1) },
  { id: 'week', addedAt: at(7) }, { id: 'q', pinned: true },
  { id: 'a', addedAt: at(2) }, { id: 'unknown' }, { id: 'b', addedAt: at(2) },
  { id: 'unpin', addedAt: at(0), pinned: false },
].map(Object.freeze));
const ids = list => list.map(row => row.id);

test('shuffle pins and old works independently, newest first in between, no duplicates', () => {
  const recent = ['unpin', 'b', 'a', 'week'];
  assert.deepEqual(ids(orderReels(input, () => 0, now)), ['q', 'p', ...recent, 'unknown', 'old']);
  assert.deepEqual(ids(orderReels(input, () => .99, now)), ['p', 'q', ...recent, 'old', 'unknown']);
});
test('direct link still selects a non-pinned work', () => {
  const result = startWithReel(orderReels(input), 'https://example.com/?id=old');
  assert.equal(result[0].id, 'old');
  assert.equal(new Set(ids(result)).size, input.length);
});
test('empty, single and unpinned former opening works', () => {
  assert.deepEqual(orderReels([]), []);
  const single = [{ id: 'only', pinned: true }];
  assert.deepEqual(orderReels(single), single);
  assert.deepEqual(ids(orderReels([{ id: 'design-move' }, { id: 'today', addedAt: at(0) }], Math.random, now)), ['today', 'design-move']);
});
