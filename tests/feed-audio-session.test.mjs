import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/features/feed/feedAudio.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function setupAudio(support, resume = async () => {}, decode = async () => ({ duration: 10 })) {
  const events = [];
  const starts = [];
  const reads = [];
  const clock = { time: 0 };
  let type = 'auto';
  const audioSession = {
    get type() { return type; },
    set type(next) {
      events.push(next);
      if (support === 'throws') throw new Error('Audio Session unavailable');
      type = next;
    },
  };
  class AudioContext {
    state = 'running';
    get currentTime() { return clock.time; }
    decodeAudioData(bytes) { return decode(bytes); }
    createBufferSource() {
      return {
        start(at, offset) { starts.push({ at, offset }); },
        stop() { events.push('stop'); },
        connect() {},
        disconnect() {},
      };
    }
    constructor() { events.push('context'); }
    async resume() {
      events.push('resume');
      await resume();
    }
  }

  const exports = {};
  runInNewContext(outputText, {
    exports,
    navigator: support === 'absent' ? {} : { audioSession },
    AudioContext,
    require(name) {
      if (name === './audioDebug') return { audioTrace() {} };
      if (name === './videoCache') return { readAudio: source => {
        reads.push(source);
        return Promise.resolve(new ArrayBuffer(1));
      } };
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { audio: exports.createFeedAudio(), events, starts, clock, reads };
}

const videoAt = currentTime => ({ currentTime, paused: false, seeking: false, readyState: 4, loop: true });

test('playing, play promise and frame callbacks only start sound once after video advances', async () => {
  const { audio, starts } = setupAudio('available');
  await audio.enable(true);
  const video = videoAt(0);
  await audio.sync('one', video);
  assert.deepEqual(starts, []);
  video.currentTime = .03;
  await Promise.all([audio.sync('one', video), audio.sync('one', video)]);
  assert.deepEqual(starts, [{ at: 0, offset: .03 }]);
});

test('a late decode never seeks sound back to zero or survives a waiting event', async () => {
  const { audio, starts } = setupAudio('available');
  await audio.enable(true);
  const video = videoAt(.04);
  const first = audio.sync('one', video);
  video.currentTime = 0;
  await first;
  video.currentTime = .1;
  const second = audio.sync('one', video);
  audio.stop();
  await second;
  assert.deepEqual(starts, []);
  video.currentTime = .2;
  await audio.sync('one', video);
  assert.deepEqual(starts, [{ at: 0, offset: .2 }]);
});

test('isolated drift, frozen media and the loop seam do not duplicate sound, persistent drift resyncs', async () => {
  const { audio, starts, clock } = setupAudio('available');
  await audio.enable(true);
  const video = videoAt(.02);
  const sample = (time, media) => {
    clock.time = time;
    video.currentTime = media;
    return audio.sync('one', video);
  };
  await sample(0, .02);
  await sample(.3, .02);
  await sample(.6, .02);
  await sample(.8, .82);
  await sample(9.96, .01);
  await sample(10.3, .02);
  assert.equal(starts.length, 1);
  await sample(10.55, .27);
  assert.ok(Math.abs(starts[1].offset - .57) < .001);
  assert.ok(Math.abs(starts[1].at - 10.85) < .001);
});

test('the prepared window releases both raw and decoded audio for distant reels', async () => {
  let decodes = 0;
  const { audio, reads } = setupAudio('available', undefined, async () => {
    decodes++;
    return { duration: 10 };
  });
  await audio.enable(true);
  for (const window of [['one','two'], ['two','three'], ['one','two']]) {
    audio.prepare(window);
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.deepEqual(reads, ['one', 'two', 'three', 'one']);
  assert.equal(decodes, 4);
});

test('explicit sound activation selects playback before creating or resuming Web Audio', async () => {
  const { audio, events } = setupAudio('available');
  assert.deepEqual(events, []);
  await audio.enable(true);
  await audio.enable(true);
  await audio.enable(false);
  assert.deepEqual(events, ['playback', 'context', 'resume', 'resume', 'auto']);
});

test('missing or unavailable Audio Session keeps the existing Web Audio path', async () => {
  for (const support of ['absent', 'throws']) {
    const { audio, events } = setupAudio(support);
    await audio.enable(true);
    await audio.enable(false);
    assert.deepEqual(events.filter(event => event === 'context' || event === 'resume'), ['context', 'resume']);
  }
});

test('a failed attempt to start sound restores the automatic session', async () => {
  const { audio, events } = setupAudio('available', async () => { throw new Error('Resume failed'); });
  await assert.rejects(audio.enable(true), /Resume failed/);
  assert.deepEqual(events, ['playback', 'context', 'resume', 'auto']);
});

test('an older failure cannot undo a more recent successful activation', async () => {
  let rejectFirstResume;
  const firstResume = new Promise((_, reject) => { rejectFirstResume = reject; });
  let attempts = 0;
  const { audio, events } = setupAudio('available', async () => {
    if (++attempts === 1) await firstResume;
  });
  const first = audio.enable(true);
  await audio.enable(true);
  rejectFirstResume(new Error('Old resume failed'));
  await first;
  assert.deepEqual(events, ['playback', 'context', 'resume', 'resume']);
});

test('after buffering the beginning continues from the last heard sample, a new activation starts fresh', async () => {
  const { audio, starts, clock } = setupAudio('available');
  await audio.enable(true);
  const video = videoAt(.04);
  await audio.sync('one', video);
  clock.time = .56;
  audio.buffering();
  audio.buffering();
  clock.time = 1;
  video.currentTime = .12;
  await audio.sync('one', video);
  assert.ok(Math.abs(starts[1].offset - .60) < .001);
  assert.ok(Math.abs(starts[1].at - 1.48) < .001);
  audio.stop();
  await audio.sync('two', videoAt(.03));
  assert.deepEqual(starts[2], { at: 1, offset: .03 });
});
