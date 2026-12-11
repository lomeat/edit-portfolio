import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isDirectMediaName, mediaFileStat, webOutputName } from './media-files.mjs';

async function readJson(filename, fallback) {
  try { return JSON.parse(await readFile(filename, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

async function fileHash(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex');
}

async function writeJson(filename, value) {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2) + '\n');
    await rename(temporary, filename);
  } finally { await rm(temporary, { force: true }); }
}

/** Keep published identifiers stable when an original is renamed. */
export async function discoverVideoSources(root) {
  const directory = path.join(root, 'public/videos');
  const registryPath = path.join(root, 'scripts/video-sources.json');
  await mkdir(directory, { recursive: true });
  const sources = await readJson(registryPath, []);
  const manifest = await readJson(path.join(directory, 'web/manifest.json'), { videos: [] });
  const safe = entry => /^[a-zA-Z0-9_-]+$/.test(entry.id ?? '') && isDirectMediaName(entry.source) && isDirectMediaName(entry.output);
  if (sources.some(entry => !safe(entry))) throw new Error('Небезопасная запись реестра видео');
  // Recover only known manifest entries, never arbitrary files in web/.
  for (const entry of manifest.videos) {
    if (!safe(entry) || sources.some(source => source.id === entry.id)) continue;
    const file = await mediaFileStat(root, 'public/videos/web', entry.output);
    if (file?.size > 0) sources.push({ id: entry.id, source: entry.source, output: entry.output });
  }
  const files = (await readdir(directory, { withFileTypes: true }))
    .filter(entry => entry.isFile() && /\.(mp4|mov|m4v|webm)$/i.test(entry.name))
    .map(entry => entry.name)
    .sort((a, b) => a.localeCompare(b, 'ru'));
  const available = new Set(files);
  const registered = new Set(sources.map(entry => entry.source));
  const missing = sources.filter(entry => !available.has(entry.source));
  const unregistered = files.filter(filename => !registered.has(filename));
  const hashes = new Map();
  if (missing.length) {
    for (const filename of unregistered) hashes.set(filename, await fileHash(path.join(directory, filename)));
  }
  for (const entry of missing) {
    const old = manifest.videos.find(video => video.id === entry.id);
    if (!old?.sourceSha256) continue;
    const renamed = unregistered.find(filename => !registered.has(filename) && hashes.get(filename) === old.sourceSha256);
    if (renamed) {
      entry.source = renamed;
      registered.add(renamed);
    }
  }
  const ids = new Set(sources.map(entry => entry.id));
  const outputKey = name => name.normalize('NFC').toLocaleLowerCase('en');
  const outputs = new Set(sources.map(entry => outputKey(entry.output)));
  for (const filename of files) {
    if (registered.has(filename)) continue;
    const hash = createHash('sha256').update(filename.normalize('NFC')).digest('hex');
    let id = `video-${hash.slice(0, 12)}`;
    if (ids.has(id)) id = `video-${hash}`;
    if (ids.has(id)) throw new Error(`Повторяющийся идентификатор файла: ${filename}`);
    let output = webOutputName(filename);
    if (outputs.has(outputKey(output))) output = webOutputName(filename, id);
    if (outputs.has(outputKey(output))) throw new Error(`Повторяющееся имя веб-копии: ${filename}`);
    sources.push({ id, source: filename, output });
    outputs.add(outputKey(output));
    registered.add(filename);
    ids.add(id);
  }
  const active = [];
  for (const entry of sources) {
    const web = await mediaFileStat(root, 'public/videos/web', entry.output);
    // The registry itself is a known reference, even if a failed verification
    // removed its manifest row. Preserve user metadata; prepared stays false.
    if (available.has(entry.source) || web?.size > 0) active.push(entry);
  }
  const serialized = JSON.stringify(active, null, 2) + '\n';
  let previous;
  try { previous = await readFile(registryPath, 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (previous !== serialized) {
    await mkdir(path.dirname(registryPath), { recursive: true });
    await writeJson(registryPath, active);
  }
  return active;
}

const canonicalAuthors = new Map([
  ['оскар', 'Оскар'], ['oskar', 'Оскар'], ['oscar', 'Оскар'],
  ['вероника', 'Вероника'], ['точки', 'Точки'],
]);

function entries(value) {
  return [...new Set(value.toLocaleLowerCase('ru').split(/[\s,;]+/u).filter(Boolean))];
}

/** Suggestions come from explicit file labels; unknown work is left unspecified. */
export function suggestMetadata(filename) {
  const stem = path.basename(filename).normalize('NFC').replace(/\.(mp4|mov|m4v|webm)$/i, '').trim();
  // JavaScript word boundaries do not classify Cyrillic as word characters.
  const annotation = /\((?=[^)]*(?:сложность|теги|тип|категории))[^)]*\)/giu;
  const blocks = stem.match(annotation) ?? [];
  const labels = blocks.map(value => value.slice(1, -1)).join(', ');
  const clean = stem.replace(annotation, '').replace(/\s+/gu, ' ').trim();
  const separator = clean.match(/^(.+?)\s+[-–—]\s+(.+)$/u);
  let author = '';
  let title = clean;
  if (separator) {
    author = canonicalAuthors.get(separator[1].toLocaleLowerCase('ru')) ?? separator[1].trim();
    title = separator[2].trim();
  } else {
    const first = clean.match(/^(оскар|oskar|oscar|вероника|точки)\s+(.+)$/iu);
    if (first) {
      author = canonicalAuthors.get(first[1].toLocaleLowerCase('ru'));
      title = first[2].trim();
    }
  }
  const difficulty = labels.match(/(?:^|[,;]\s*)сложность\s*[:=]?\s*(сложный|средний|простой)/iu)?.[1]?.toLocaleLowerCase('ru');
  const tagText = labels.match(/(?:^|[,;]\s*)теги\s*[:=]?\s*(.*?)(?=\s*[,;]\s*(?:сложность|типы?|категории)|$)/iu)?.[1];
  const categoryText = labels.match(/(?:^|[,;]\s*)(?:типы?|категории)\s*[:=]?\s*(.*?)(?=\s*[,;]\s*(?:сложность|теги)|$)/iu)?.[1];
  const result = {
    title: title.charAt(0).toLocaleUpperCase('ru') + title.slice(1),
    author,
    categories: categoryText ? entries(categoryText) : [],
    tags: tagText ? entries(tagText) : [],
  };
  if (!categoryText) {
    if (/ремонт|плинтус|отделк/iu.test(stem)) result.categories.push('ремонт');
    if (/балет|танц/iu.test(stem)) result.categories.push('танцы');
    if (/пилатес|фитнес|трениров/iu.test(stem)) result.categories.push('фитнес');
  }
  if (/^балет$/iu.test(author)) {
    result.author = '';
    result.title = /^готово$/iu.test(title) ? 'Балет' : `Балет — ${title}`;
  }
  if (!tagText && /(?:^|[^a-z])sfx(?:[^a-z]|$)/iu.test(stem)) result.tags.push('звук');
  if (difficulty) result.difficulty = difficulty;
  return result;
}
