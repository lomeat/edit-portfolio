import test from 'node:test';
import assert from 'node:assert/strict';
import { wrap, slotRole, advance } from '../src/features/feed/navigation.mjs';

test('last-to-first keeps the destination media element and its source across rebase', () => {
  let state = { index: 0, centerSlot: 0 };
  for (const direction of [...Array(23).fill(1), ...Array(17).fill(-1)]) {
    const sourcesBefore = [0, 1, 2].map(slot => wrap(state.index + slotRole(slot, state.centerSlot), 5));
    const destination = wrap(state.centerSlot + direction, 3);
    const next = advance(state.index, state.centerSlot, direction, 5);
    assert.equal(destination, next.centerSlot);
    assert.equal(sourcesBefore[destination], next.index);
    assert.equal(slotRole(destination, next.centerSlot), 0);
    state = next;
  }
});

test('empty/single/two-work datasets do not produce invalid indices', () => {
  assert.equal(wrap(-5, 0), 0);
  for (const count of [1, 2]) {
    for (let i = -30; i < 30; i++) assert.ok(wrap(i, count) >= 0 && wrap(i, count) < count);
  }
});
