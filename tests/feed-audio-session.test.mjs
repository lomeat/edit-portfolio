import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/features/feed/feedAudio.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function setupAudio(support, resume = async () => {}) {
  const events = [];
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
      if (name === './videoCache') return { readAudio: () => Promise.resolve(new ArrayBuffer(0)) };
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { audio: exports.createFeedAudio(), events };
}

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
