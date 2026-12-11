import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomUUID } from 'node:crypto';

export class ReelDeletionError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new ReelDeletionError(status, message); };
const direct = value => typeof value === 'string' && value !== '.' && value !== '..' &&
  value === path.basename(value) && !/[\\\0]/.test(value) && !value.startsWith('.');
const fileKey = value => value.normalize('NFC').toLocaleLowerCase('ru');

export function preparationLockPath(root) {
  return path.join(os.tmpdir(), `reels-prepare-${createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 20)}.lock`);
}

async function acquireLock(root, io) {
  const filename = preparationLockPath(root);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const handle = await io.open(filename, 'wx', 0o600);
      try { await handle.writeFile(String(process.pid)); }
      finally { await handle.close(); }
      return async () => {
        try { if (await io.readFile(filename, 'utf8') === String(process.pid)) await io.unlink(filename); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let pid;
      try { pid = Number(await io.readFile(filename, 'utf8')); }
      catch (readError) { if (readError.code === 'ENOENT') continue; throw readError; }
      let alive = true;
      if (Number.isInteger(pid) && pid > 0) {
        try { process.kill(pid, 0); }
        catch (probeError) { if (probeError.code === 'ESRCH') alive = false; }
      }
      if (alive || attempt === 1) fail(409, 'Дождитесь завершения подготовки видео перед удалением');
      try { await io.unlink(filename); } catch (removeError) { if (removeError.code !== 'ENOENT') throw removeError; }
    }
  }
  fail(409, 'Подготовка видео уже запущена');
}

async function safeDirectory(root, relative, io) {
  let current = root;
  for (const segment of relative.split('/')) {
    current = path.join(current, segment);
    const info = await io.lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink()) fail(400, 'Каталог медиа или данных не должен быть ссылкой');
  }
  return current;
}

async function regularFile(filename, io, optional = false) {
  try {
    const info = await io.lstat(filename);
    if (!info.isFile() || info.isSymbolicLink()) fail(400, 'Разрешено удалять только обычные файлы выбранного ролика');
    return true;
  } catch (error) { if (optional && error.code === 'ENOENT') return false; throw error; }
}

async function atomicWrite(filename, contents, io) {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  try { await io.writeFile(temporary, contents, { flag: 'wx' }); await io.rename(temporary, filename); }
  finally { await io.rm(temporary, { force: true }); }
}

/** Caller holds the store's serial queue. Only paths derived from trusted records are used. */
export async function deleteReelFiles(root, id, nextPortfolio, commitPortfolio, { io = fs } = {}) {
  root = path.resolve(root);
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id)) fail(400, 'Некорректный ID ролика');
  const release = await acquireLock(root, io);
  let stage;
  try {
    const originals = await safeDirectory(root, 'public/videos', io);
    const web = await safeDirectory(root, 'public/videos/web', io);
    await safeDirectory(root, 'scripts', io);
    await safeDirectory(root, 'src/data', io);
    const registryPath = path.join(root, 'scripts/video-sources.json');
    const manifestPath = path.join(web, 'manifest.json');
    const portfolioPath = path.join(root, 'src/data/portfolio.json');
    await regularFile(registryPath, io); await regularFile(portfolioPath, io);
    const registryRaw = await io.readFile(registryPath);
    const portfolioRaw = await io.readFile(portfolioPath);
    const manifestExists = await regularFile(manifestPath, io, true);
    const manifestRaw = manifestExists ? await io.readFile(manifestPath) : null;
    const registry = JSON.parse(registryRaw);
    const manifest = manifestRaw ? JSON.parse(manifestRaw) : { videos: [] };
    const selected = registry.find(source => source.id === id);
    if (!selected) fail(404, 'Ролик уже удалён или не найден');
    if (!direct(selected.source) || !/\.(mp4|mov|m4v|webm)$/i.test(selected.source) ||
        !direct(selected.output) || !/\.mp4$/i.test(selected.output)) fail(400, 'Небезопасный путь к ролику');
    const prepared = manifest.videos.filter(video => video.id === id);
    if (prepared.some(video => video.output !== selected.output)) fail(400, 'Веб-копия не соответствует реестру');
    if (registry.some(source => source.id !== id &&
      (fileKey(source.source) === fileKey(selected.source) || fileKey(source.output) === fileKey(selected.output))) ||
      manifest.videos.some(video => video.id !== id && fileKey(video.output) === fileKey(selected.output))) {
      fail(409, 'Файл используется другой работой; удаление остановлено');
    }
    const stem = selected.output.slice(0, -4);
    const escapedStem = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const audioPattern = new RegExp(`^${escapedStem}\\.[a-f0-9]{12}\\.m4a$`, 'i');
    const names = await io.readdir(web);
    const webAssets = [selected.output, ...names.filter(name => audioPattern.test(name))];
    const selectedWebNames = new Set(webAssets.map(fileKey));
    const sharedWeb = [...registry, ...manifest.videos].some(record => record.id !== id &&
      typeof record.output === 'string' && selectedWebNames.has(fileKey(record.output)));
    const sharedPublicPath = nextPortfolio.reels.some(reel => {
      if (typeof reel.src !== 'string') return false;
      try {
        const source = decodeURIComponent(new URL(reel.src, 'http://localhost').pathname);
        return webAssets.some(name => fileKey(source) === fileKey(`/videos/web/${name}`));
      } catch { return false; }
    });
    if (sharedWeb || sharedPublicPath) fail(409, 'Файл используется другой работой; удаление остановлено');
    const assets = [path.join(originals, selected.source), ...webAssets.map(name => path.join(web, name))];
    const existing = [];
    for (const filename of assets) if (await regularFile(filename, io, true)) existing.push(filename);
    stage = path.join(root, `.reels-delete-${randomUUID()}`);
    await io.mkdir(stage, { mode: 0o700 });
    // An interrupted process leaves enough information here for manual recovery.
    await io.writeFile(path.join(stage, 'registry.before.json'), registryRaw);
    await io.writeFile(path.join(stage, 'portfolio.before.json'), portfolioRaw);
    if (manifestRaw) await io.writeFile(path.join(stage, 'manifest.before.json'), manifestRaw);
    const moved = [];
    await io.writeFile(path.join(stage, 'recovery.json'), JSON.stringify({
      id, files: existing.map((filename, index) => ({ original: path.relative(root, filename), staged: `asset-${index}` })),
    }, null, 2));
    try {
      for (const [index, filename] of existing.entries()) {
        const temporary = path.join(stage, `asset-${index}`);
        await io.rename(filename, temporary); moved.push({ filename, temporary });
      }
      await atomicWrite(registryPath, JSON.stringify(registry.filter(source => source.id !== id), null, 2) + '\n', io);
      if (manifestExists) await atomicWrite(manifestPath, JSON.stringify({
        ...manifest, videos: manifest.videos.filter(video => video.id !== id),
      }, null, 2) + '\n', io);
      await commitPortfolio(nextPortfolio);
    } catch (error) {
      const failures = [];
      for (const [filename, contents] of [[registryPath, registryRaw], [manifestPath, manifestRaw], [portfolioPath, portfolioRaw]]) {
        if (contents === null) continue;
        try { await atomicWrite(filename, contents, io); } catch (restoreError) { failures.push(restoreError); }
      }
      for (const entry of moved.reverse()) {
        try { await io.rename(entry.temporary, entry.filename); } catch (restoreError) { failures.push(restoreError); }
      }
      if (failures.length) fail(500, `Не удалось полностью отменить удаление. Резерв сохранён: ${stage}`);
      await io.rm(stage, { recursive: true, force: true }); stage = undefined;
      throw error;
    }
    try { await io.rm(stage, { recursive: true }); stage = undefined; }
    catch { fail(500, `Ролик удалён из каталога, но временные файлы требуют очистки: ${stage}`); }
    return registry.filter(source => source.id !== id);
  } finally { await release(); }
}
