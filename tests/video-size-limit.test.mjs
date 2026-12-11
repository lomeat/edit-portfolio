import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_WEB_VIDEO_BYTES, MAX_SIZE_LIMIT_CRF, nextSizeLimitedCrf } from '../scripts/video-size-limit.mjs';

test('video cap is decimal 50 MB and equality requires another encode', () => {
  assert.equal(MAX_WEB_VIDEO_BYTES, 50_000_000);
  assert.equal(nextSizeLimitedCrf(21, 49_999_999), 21);
  assert(nextSizeLimitedCrf(21, 50_000_000) > 21);
});
test('measured oversize predicts a stronger next pass without exceeding the quality bound', () => {
  const next = nextSizeLimitedCrf(21, 107_732_925);
  assert(next > nextSizeLimitedCrf(21, 50_274_179));
  assert(next <= MAX_SIZE_LIMIT_CRF);
  assert.equal(nextSizeLimitedCrf(39, 200_000_000), 40);
});
test('a file still oversized at the bound fails rather than looping forever', () => {
  assert.throws(() => nextSizeLimitedCrf(MAX_SIZE_LIMIT_CRF, 50_000_000), /Не удалось/);
  assert.throws(() => nextSizeLimitedCrf(21, NaN), /Некорректный/);
});
