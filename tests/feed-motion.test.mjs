import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as wheel from '../src/features/feed/wheel-gesture.mjs';

const source = readFileSync(new URL('../src/features/feed/useFeedMotion.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source + '\nexport { createMotion };', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function setup(t, { native = true, reduced = false } = {}) {
  const window = new EventTarget();
  window.matchMedia = () => ({ matches: reduced });
  const frames = new Map(), animations = [], writes = [], settled = [], offsets = [];
  let frameId = 0;
  const track = {
    style: {
      set transform(value) { writes.push(value); },
      get transform() { return writes.at(-1); },
    },
  };
  if (native) track.animate = (keyframes, options) => {
    const animation = { keyframes, options, currentTime: 0, cancel() { this.transformOnCancel = track.style.transform; this.cancelled = true; } };
    animations.push(animation);
    return animation;
  };
  class Element extends EventTarget {
    dataset = {};
    querySelector(selector) { return selector === '.reel-track' ? track : null; }
    getBoundingClientRect() { return { height: 800 }; }
    setPointerCapture() {}
    hasPointerCapture() { return false; }
  }
  const element = new Element();
  const exports = {};
  runInNewContext(outputText, {
    exports, Element, window, document: new EventTarget(), performance: { now: () => 0 },
    require: name => name === './wheel-gesture.mjs' ? wheel : {},
    requestAnimationFrame(fn) { frames.set(++frameId, fn); return frameId; },
    cancelAnimationFrame(id) { frames.delete(id); },
  });
  const motion = exports.createMotion(element, { current: {
    onOffset(offset, height) { offsets.push(offset / height); },
    onSettle(direction) {
      assert.equal(track.style.transform, '', 'slot layout must see the final track position');
      settled.push(direction);
    },
  } });
  t.after(() => motion.dispose());
  function drag(distance, cancel = false) {
    const event = { isPrimary: true, pointerId: 1, pointerType: 'touch', target: element, clientX: 0 };
    motion.pointerDown({ ...event, clientY: 400, timeStamp: 0 });
    const moved = { ...event, clientY: 400 - distance, timeStamp: 60 };
    motion.pointerMove(moved);
    if (cancel) motion.pointerCancel(moved);
    else motion.pointerUp(moved);
    return animations.at(-1);
  }
  function frame(time) {
    if (animations.length) animations.at(-1).currentTime = time;
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach(fn => fn(time));
  }
  return { drag, frame, window, writes, settled, offsets, motion, frames };
}

test('native settling crosses halfway without writing transforms from JS on each frame', t => {
  const { drag, frame, writes, settled, offsets, motion } = setup(t);
  const a = drag(120);
  assert.match(a.keyframes[0].transform, /-120px/);
  assert.match(a.keyframes[1].transform, /-800px/);
  const writesAtRelease = writes.length;
  frame(a.options.duration * .05);
  assert.ok(offsets.every(offset => offset < .5));
  frame(a.options.duration * .9);
  assert.ok(offsets.at(-1) > .5);
  assert.equal(writes.length, writesAtRelease);
  assert.deepEqual(settled, []);
  a.onfinish();
  assert.equal(a.transformOnCancel, '', 'removing the animation must not expose the drag offset');
  assert.deepEqual(settled, [1]);
  assert.equal(motion.isMoving(), false);
  assert.equal(writes.at(-1), '');
});

test('cancelling beyond halfway returns to the current reel', t => {
  const { drag, frame, offsets, settled, writes } = setup(t);
  const a = drag(-510, true);
  assert.ok(offsets.at(-1) < -.5);
  frame(a.options.duration * .9);
  assert.ok(Math.abs(offsets.at(-1)) < .5);
  a.onfinish();
  assert.deepEqual(settled, [0]);
  assert.equal(writes.at(-1), '');
});

test('resize commits once and a stale completion cannot finish a later swipe', t => {
  const { drag, window, settled, motion, frames } = setup(t);
  const a = drag(120);
  const stale = a.onfinish;
  window.dispatchEvent(new Event('resize'));
  assert.ok(a.cancelled);
  assert.equal(frames.size, 0);
  assert.deepEqual(settled, [1]);
  const next = drag(-120);
  stale();
  assert.ok(motion.isMoving());
  next.onfinish();
  assert.deepEqual(settled, [1, -1]);
});

test('reduced motion commits immediately without animation', t => {
  const { drag, frames, settled, writes } = setup(t, { reduced: true });
  assert.equal(drag(120), undefined);
  assert.deepEqual(settled, [1]);
  assert.equal(frames.size, 0);
  assert.equal(writes.at(-1), '');
});

test('without Web Animations the fallback still crosses halfway and resets', t => {
  const { drag, frame, offsets, settled, writes } = setup(t, { native: false });
  drag(-120);
  frame(160);
  assert.ok(offsets.at(-1) < -.5);
  frame(300);
  assert.deepEqual(settled, [-1]);
  assert.equal(writes.at(-1), '');
});
