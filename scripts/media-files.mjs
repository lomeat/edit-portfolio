import { lstat } from 'node:fs/promises';
import path from 'node:path';

export const isDirectMediaName = value => typeof value === 'string' && value.length > 0 && value !== '.' && value !== '..' && !/[\\/\0]/.test(value) && !value.startsWith('.');

export function webOutputName(source, id) {
  if (!isDirectMediaName(source) || (id !== undefined && !/^[a-zA-Z0-9_-]+$/.test(id))) throw new Error('Небезопасное имя медиа');
  const stem = source.replace(/\.[^.]+$/, '');
  return `${stem}${id ? `--${id}` : ''}.mp4`;
}

export function webSourceUrl(output) {
  if (!isDirectMediaName(output)) throw new Error('Небезопасное имя веб-копии');
  return `/videos/web/${encodeURIComponent(output)}`;
}

/** Lightweight catalogue checks, deliberately without reading/hashing media. */
export async function mediaFileStat(root, relativeDirectory, name) {
  if (!isDirectMediaName(name)) return null;
  let directory = path.resolve(root);
  try {
    for (const segment of relativeDirectory.split('/')) {
      directory = path.join(directory, segment);
      const info = await lstat(directory);
      if (!info.isDirectory() || info.isSymbolicLink()) return null;
    }
    const info = await lstat(path.join(directory, name));
    return info.isFile() && !info.isSymbolicLink() ? info : null;
  } catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null; throw error; }
}

export async function inspectMediaFiles(root, source, record) {
  const [original, web] = await Promise.all([
    mediaFileStat(root, 'public/videos', source.source),
    mediaFileStat(root, 'public/videos/web', source.output),
  ]);
  const matched = record?.id === source.id && record.output === source.output;
  const hash = matched && /^[a-f0-9]{64}$/i.test(record.outputSha256 ?? '') ? record.outputSha256 : null;
  const audioOutput = matched && (record.audioOutput ?? (hash ? source.output.replace(/\.mp4$/i, `.${hash.slice(0, 12)}.m4a`) : null));
  const audio = audioOutput ? await mediaFileStat(root, 'public/videos/web', audioOutput) : null;
  return {
    originalExists: !!original,
    webExists: !!web && web.size > 0,
    prepared: !!(matched && hash && web?.size > 0 && web.size < 50_000_000 &&
      web.size === record.outputBytes && record.audioCodec === 'aac' && audio?.size > 0 &&
      (record.audioBytes === undefined || audio.size === record.audioBytes)),
  };
}
