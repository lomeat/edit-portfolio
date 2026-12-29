import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/features/feed/videoCache.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const tick = () => new Promise(resolve => setImmediate(resolve));
const sources = Array.from({ length: 10 }, (_, i) => '/v' + i + '.mp4');
const version = '0123456789abcdef';
const videos = sources.map(src => ({ src, outputSha256: version }));
const blob = new Blob(['media'], { type: 'video/mp4' });

function fixture(fetch, stored = new Map()) {
  const reads = [], revoked = [];
  let serial = 0;
  function request(result) {
    const req = { result };
    queueMicrotask(() => req.onsuccess());
    return req;
  }
  const store = {
    get(path) { reads.push(path); return request(stored.get(path)); },
    put(entry) { stored.set(entry.source, entry); },
  };
  const exports = {};
  runInNewContext(outputText, {
    exports, fetch, AbortController,
    require: () => ({ default: { videos } }),
    URL: {
      createObjectURL: () => 'blob:' + serial++,
      revokeObjectURL: url => revoked.push(url),
    },
    indexedDB: { open: () => request({ transaction: () => ({ objectStore: () => store }) }) },
  });
  return { cache: exports, stored, reads, revoked };
}

test('reads only the current window, restores versioned media and protects live slots during a cancelled swipe', async () => {
  const stored = new Map(sources.map(source => [source, { version, source, blob }]));
  const audio = '/v0.0123456789ab.m4a';
  stored.set(audio, { source: audio, version: audio, blob });
  const network = [];
  const { cache, reads, revoked } = fixture(url => network.push(url), stored);
  await cache.restoreVideoCache(sources);
  assert.deepEqual(reads, sources.slice(0, 4));
  cache.cacheVideos(sources);
  cache.retainVideoUrls(sources.slice(0, 3));
  const firstUrl = cache.videoUrl(sources[0]);
  assert.match(firstUrl, /^blob:/);
  await Promise.all([cache.readAudio(sources[0]), cache.readAudio(sources[0])]);
  assert.deepEqual(reads, [...sources.slice(0, 4), audio]);
  cache.cacheVideos(sources.slice(1, 5));
  cache.cacheVideos(sources.slice(0, 4));
  assert.equal(cache.videoUrl(sources[0]), firstUrl);
  assert.deepEqual(revoked, []);
  cache.cacheVideos(sources.slice(1, 5));
  cache.retainVideoUrls(sources.slice(1, 4));
  assert.deepEqual(revoked, [firstUrl]);
  await tick();
  assert.deepEqual(network, []);
});

test('limits concurrent requests to the next two, cancels obsolete downloads and skips stale cache versions', async () => {
  const network = [];
  const { cache, stored } = fixture((url, { signal }) => new Promise(resolve => {
    network.push({ url, signal, finish: () => resolve({ status: 200, blob: async () => blob }) });
  }));
  stored.set(sources[0], { version: 'outdated', blob });
  await cache.restoreVideoCache(sources);
  cache.cacheVideos(sources);
  await tick();
  assert.deepEqual(network.map(item => item.url), sources.slice(1, 3).map(path => path + '?v=' + version));
  assert.match(cache.videoUrl(sources[0]), /\?v=/);
  cache.cacheVideos(sources.slice(4));
  await tick();
  assert.ok(network.slice(0, 2).every(item => item.signal.aborted));
  network.forEach(item => item.finish());
  await tick();
  network.slice(4).forEach(item => item.finish());
  await tick();
  assert.equal(network.length, 6);
  assert.equal(stored.has(sources[1]), false);
  for (const path of sources.slice(4, 8)) assert.equal(stored.get(path).version, version);
});
