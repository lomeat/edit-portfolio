export const MAX_WEB_VIDEO_BYTES = 50_000_000;
export const MAX_SIZE_LIMIT_CRF = 40;

/** A measured size guides the next encode; only an actual file below the cap is accepted. */
export function nextSizeLimitedCrf(crf, bytes) {
  if (!Number.isFinite(crf) || !Number.isFinite(bytes) || bytes < 0) throw new TypeError('Некорректный результат кодирования');
  if (bytes < MAX_WEB_VIDEO_BYTES) return crf;
  const step = Math.max(1, Math.ceil(6 * Math.log2(bytes / (MAX_WEB_VIDEO_BYTES * .98))));
  const next = Math.min(MAX_SIZE_LIMIT_CRF, crf + step);
  if (next <= crf) throw new Error('Не удалось уложить видео в 50 МБ в допустимом диапазоне качества');
  return next;
}
