import test from 'node:test';
import assert from 'node:assert/strict';
import { hiddenPills } from '../src/features/feed/pillLayout.mjs';

test('no counter when the entire row fits exactly or is empty', () => {
  for (const widths of [[], [80, 65], [150]]) assert.equal(hiddenPills(widths, 150, 5, 36), 0);
});
test('counts whole pills hidden to fit the final control', () => {
  const widths = [70, 70, 60, 75, 65];
  assert.equal(hiddenPills(widths, 200, 5, 36), 3);
  assert.equal(hiddenPills(widths, 186, 5, 36), 3);
  assert.equal(hiddenPills(widths, 185, 5, 36), 4);
  assert.equal(hiddenPills(widths, 100, 5, 36), 5);
});
test('fractional author width fits beside the counter', () => {
  assert.equal(hiddenPills([79.625, 65, 65], 121, 5, 36), 2);
});
