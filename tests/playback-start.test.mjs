import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/features/feed/playbackStart.ts', import.meta.url), 'utf8');
const exports = {};
runInNewContext(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports });

function player() {
  const frames = new Map();
  let id = 0;
  return {
    paused: false, seeking: false, currentTime: 0, readyState: 4, frames,
    requestVideoFrameCallback(callback) { frames.set(++id, callback); return id; },
    cancelVideoFrameCallback(key) { frames.delete(key); },
    show(time) {
      const [key, frame] = frames.entries().next().value;
      frames.delete(key);
      this.currentTime = time;
      frame(0, { mediaTime: time });
    },
  };
}

test('play resolution, playing and a stationary frame cannot double-start audio', () => {
  const start = exports.createPlaybackStart(), video = player();
  let count = 0;
  const play = () => count++;
  start.reset(video);
  start.watch(video, play);
  start.watch(video, play);
  assert.equal(video.frames.size, 1);
  video.show(0);
  assert.equal(count, 0);
  video.show(.033);
  start.watch(video, play, true);
  assert.equal(count, 1);
  assert.equal(video.frames.size, 0);
});

test('stale callback after a cancelled swipe cannot restart the wrong track', () => {
  const start = exports.createPlaybackStart(), a = player(), b = player();
  a.currentTime = 2;
  start.reset(b);
  start.watch(b, () => assert.fail('inactive track started'));
  const stale = b.frames.get(1);
  start.reset(a);
  b.currentTime = .2;
  stale(0, { mediaTime: .2 });
  assert.equal(b.frames.size, 0);
  start.watch(a, () => {}, true);
  assert.equal(start.isMoving(a), false);
  a.show(2.04);
  assert.ok(start.isMoving(a));
});

test('buffering, seek and fallback without frame callbacks wait for actual progress', () => {
  const start = exports.createPlaybackStart(), video = player();
  delete video.requestVideoFrameCallback;
  video.currentTime = 3;
  start.reset(video);
  const play = () => {};
  start.watch(video, play);
  video.readyState = 2;
  video.currentTime = 3.02;
  start.watch(video, play, true);
  assert.equal(start.isMoving(video), false);
  video.readyState = 4;
  video.seeking = true;
  start.watch(video, play, true);
  assert.equal(start.isMoving(video), false);
  video.seeking = false;
  start.watch(video, play, true);
  assert.ok(start.isMoving(video));
  start.reset();
  assert.equal(start.isMoving(video), false);
});
