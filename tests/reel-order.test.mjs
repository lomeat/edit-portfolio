import test from 'node:test';
import assert from 'node:assert/strict';
import { orderReels } from '../src/data/reel-order.mjs';

const pins = ['design-move', 'video-5e81411bf470', 'video-d1c6570e8a2f'];
const rows = ids => ids.map(id => Object.freeze({ id, title: id }));

test('the three opening works stay pinned while the tail is shuffled as an exact permutation', () => {
  const input = Object.freeze(rows(['a', pins[2], 'b', pins[0], 'c', pins[1], 'd']));
  const original = input.map(row => row.id);
  const result = orderReels(input, () => 0);
  assert.deepEqual(result.slice(0, 3).map(row => row.id), pins);
  assert.deepEqual(result.slice(3).map(row => row.id), ['b', 'c', 'd', 'a']);
  assert.equal(new Set(result.map(row => row.id)).size, input.length);
  assert.deepEqual(result.map(row => row.id).sort(), [...original].sort());
  assert.deepEqual(input.map(row => row.id), original);
  for (const row of result) assert(input.includes(row));
});

test('missing opening works are skipped without empty slots or extra entries', () => {
  const input = rows(['a', pins[2], 'b']);
  const result = orderReels(input, () => .999);
  assert.deepEqual(result.map(row => row.id), [pins[2], 'a', 'b']);
});

test('random choices affect only the unpinned portion', () => {
  const input = rows([...pins, 'a', 'b', 'c']);
  const first = orderReels(input, () => 0);
  const second = orderReels(input, () => .999);
  assert.deepEqual(first.slice(0, 3), second.slice(0, 3));
  assert.notDeepEqual(first.slice(3), second.slice(3));
});

test('empty, single and only-pinned catalogues need no random choice', () => {
  const unusedRandom = () => { throw new Error('random is not needed'); };
  assert.deepEqual(orderReels([], unusedRandom), []);
  const single = rows(['only']);
  assert.deepEqual(orderReels(single, unusedRandom), single);
  assert.deepEqual(orderReels(rows([...pins].reverse()), unusedRandom).map(row => row.id), pins);
});
