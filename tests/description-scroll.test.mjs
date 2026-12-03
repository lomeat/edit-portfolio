import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moveDescription } from '../src/features/feed/descriptionScroll.mjs';

test('a single touch first scrolls to the top and passes only the remaining distance to the sheet', () => {
  let state = { scrollTop: 140, pull: 0 };
  for (const [delta, scrollTop, pull] of [[45, 95, 0], [60, 35, 0], [55, 0, 20], [60, 0, 80]]) {
    state = moveDescription(state.scrollTop, 400, state.pull, delta);
    assert.deepEqual(state, { scrollTop, pull });
  }
});

test('reversing a partly pulled sheet first returns it before scrolling the text again', () => {
  assert.deepEqual(moveDescription(0, 400, 40, -25), { scrollTop: 0, pull: 15 });
  assert.deepEqual(moveDescription(0, 400, 15, -50), { scrollTop: 35, pull: 0 });
  assert.deepEqual(moveDescription(380, 400, 0, -50), { scrollTop: 400, pull: 0 });
});
