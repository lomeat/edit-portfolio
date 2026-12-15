import test from 'node:test';
import assert from 'node:assert/strict';
import { startWithReel, reelHref } from '../src/data/reel-links.mjs';

const base = 'https://example.com/portfolio/';
const reels = Object.freeze(['design-move', 'video-123', 'тест + & #', 'last'].map(id => ({ id })));

test('a direct link rotates the existing feed and preserves both neighbours', () => {
  const result = startWithReel(reels, base + '?id=video-123');
  assert.deepEqual(result, [reels[1], reels[2], reels[3], reels[0]]);
  assert.equal(result[0], reels[1]);
});

test('default, missing, empty and already-first ids keep the original feed', () => {
  for (const suffix of ['', '?id=deleted', '?id=', '?id=design-move']) {
    assert.equal(startWithReel(reels, base + suffix), reels);
  }
  assert.deepEqual(startWithReel([], base + '?id=video-123'), []);
});

test('every id round-trips after reshuffling, preserving the path, other parameters and hash', () => {
  const shuffled = [...reels].reverse();
  for (const reel of reels) {
    const href = reelHref(base + '?id=old&audio-debug=1&id=duplicate#top', reel.id);
    const url = new URL(href);
    assert.equal(url.origin + url.pathname, base);
    assert.deepEqual(url.searchParams.getAll('id'), [reel.id]);
    assert.equal(url.searchParams.get('audio-debug'), '1');
    assert.equal(url.hash, '#top');
    assert.equal(startWithReel(shuffled, href)[0], reel);
    assert.equal(reelHref(href, reel.id), href);
  }
});
