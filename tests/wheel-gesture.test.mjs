import test from 'node:test';
import assert from 'node:assert/strict';
import { createWheelGesture } from '../src/features/feed/wheel-gesture.mjs';

test('even a fractional first wheel step immediately advances in either direction', () => {
  for (const delta of [0.125, -0.125, 1, -1, 120, -120]) {
    const accept = createWheelGesture();
    assert.equal(accept(delta, 0), true);
  }
});

test('a fast trackpad swipe and its long momentum tail advance only once', () => {
  const accept = createWheelGesture();
  const deltas = [2, 14, 53, 120, 98, 80, 65, 50, 36, 24, 16, 11, 8, 6, 4, 3, 2, 1, 1, 0.5, 0.25];
  const accepted = deltas.filter((delta, i) => accept(delta, i * 24));
  assert.deepEqual(accepted, [2]);
});

test('a fresh light gesture is accepted after a quiet interval', () => {
  const accept = createWheelGesture();
  assert.equal(accept(-1, 0), true);
  assert.equal(accept(-1, 16), false);
  assert.equal(accept(-1, 200), true);
});

test('a deliberate reversal interrupts the previous momentum tail', () => {
  const accept = createWheelGesture();
  const deltas = [40, 35, 29, 21, 14, 9, 6, 4, 2, -32, -25, -12];
  assert.deepEqual(deltas.filter((delta, i) => accept(delta, i * 32)), [40, -32]);
});

test('a second flick during fading momentum starts a new gesture without waiting for silence', () => {
  const accept = createWheelGesture();
  const deltas = [78, 60, 43, 26, 18, 12, 8, 4, 2, 1, 45, 70, 50, 25, 12];
  assert.deepEqual(deltas.filter((delta, i) => accept(delta, i * 32)), [78, 45]);
});

test('regular wheel ticks do not require a long pause between steps', () => {
  const accept = createWheelGesture();
  assert.ok([0, 100, 200, 300].every(time => accept(1, time)));
});
