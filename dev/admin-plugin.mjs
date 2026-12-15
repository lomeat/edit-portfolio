import { readFile, mkdir, link, rm } from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPortfolioStore, AdminError } from '../scripts/portfolio-store.mjs';
import { discoverVideoSources } from '../scripts/discover-videos.mjs';
import { inspectMediaFiles, mediaFileStat, webSourceUrl } from '../scripts/media-files.mjs';

const defaultRoot = fileURLToPath(new URL('../', import.meta.url));

function json(response, status, value) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.end(JSON.stringify(value));
}

function checkOrigin(request) {
  const origin = request.headers.origin;
  if (request.headers['sec-fetch-site'] === 'cross-site') throw new AdminError(403, 'Запрос должен исходить из панели');
  if (origin) {
    let host;
    try { host = new URL(origin).host; }
    catch { throw new AdminError(403, 'Запрос должен исходить из панели'); }
    if (host !== request.headers.host) throw new AdminError(403, 'Запрос должен исходить из панели');
  }
}

async function readJson(request) {
  if (!request.headers['content-type']?.startsWith('application/json')) throw new AdminError(415, 'Ожидается JSON');
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8 * 1024 * 1024) throw new AdminError(413, 'Слишком большой запрос');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AdminError(400, 'Не удалось прочитать JSON'); }
}

export function localAdminPlugin(root = defaultRoot) {
  let child;
  let discovering = Promise.resolve([]);
  let catalogQueue = Promise.resolve();
  let deleting = false;
  function catalogTask(task) {
    const result = catalogQueue.then(task);
    catalogQueue = result.catch(() => {});
    return result;
  }
  const store = createPortfolioStore(root);
  const job = { running: false, logs: [], error: null };
  const originalsDirectory = path.resolve(root, 'public/videos');
  const portfolioPath = path.resolve(root, 'src/data/portfolio.json');
  const manifestPath = path.join(originalsDirectory, 'web/manifest.json');
  const isOriginal = file => path.dirname(path.resolve(file)) === originalsDirectory && /\.(mp4|mov|m4v|webm)$/i.test(file);

  function discover() {
    const current = discovering.catch(() => []).then(() => discoverVideoSources(root));
    discovering = current;
    return current;
  }

  function state(sources, acceptedPortfolio) {
    return catalogTask(() => stateUnlocked(sources, acceptedPortfolio));
  }

  async function stateUnlocked(sources, acceptedPortfolio) {
    sources ??= await discover();
    const portfolio = acceptedPortfolio ?? await store.read(sources);
    let manifest;
    try { manifest = JSON.parse(await readFile(path.join(root, 'public/videos/web/manifest.json'), 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      manifest = { videos: [] };
    }
    const media = await Promise.all(sources.map(async source => {
      const { originalExists, prepared } = await inspectMediaFiles(root, source, manifest.videos.find(video => video.id === source.id));
      return { id: source.id, src: webSourceUrl(source.output), source: source.source, originalExists, prepared };
    }));
    return {
      ...portfolio,
      media,
      job: { ...job, logs: [...job.logs] },
    };
  }

  function log(chunk) {
    job.logs.push(...chunk.toString().split(/\r?\n/).filter(Boolean));
    job.logs = job.logs.slice(-30);
  }

  function prepare() {
    if (job.running) return;
    job.running = true;
    job.logs = [];
    job.error = null;
    child = spawn(process.execPath, [path.join(root, 'scripts/prepare-videos.mjs'), '--pending-only'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', log);
    child.stderr.on('data', log);
    child.on('error', error => { job.error = error.message; log(error.message); });
    child.on('close', async code => {
      if (code !== 0 && !job.error) job.error = `Подготовка завершилась с ошибкой (${code}). Проверьте журнал.`;
      try { await state(); }
      catch (error) { job.error = error.message; }
      job.running = false;
      child = undefined;
    });
  }

  async function upload(request, url) {
    if (job.running) throw new AdminError(409, 'Дождитесь завершения подготовки перед загрузкой');
    const filename = url.searchParams.get('filename');
    if (!filename || filename !== path.basename(filename) || /[\\\0]/.test(filename) || !/\.(mp4|mov|m4v|webm)$/i.test(filename) || filename.startsWith('.')) {
      throw new AdminError(400, 'Выберите MP4, MOV, M4V или WebM с обычным именем файла');
    }
    const directory = path.join(root, 'public/videos');
    await mkdir(directory, { recursive: true });
    const temporary = path.join(directory, `.upload-${randomUUID()}`);
    try {
      await pipeline(request, createWriteStream(temporary, { flags: 'wx' }));
      const key = name => name.normalize('NFC').toLocaleLowerCase('en');
      const sources = await discover();
      const previous = sources.find(source => key(source.source) === key(filename));
      if (previous && !await mediaFileStat(root, 'public/videos', previous.source)) {
        const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
        const record = manifest.videos.find(video => video.id === previous.id);
        const hash = createHash('sha256');
        for await (const chunk of createReadStream(temporary)) hash.update(chunk);
        if (!/^[a-f0-9]{64}$/i.test(record?.sourceSha256 ?? '') || hash.digest('hex') !== record.sourceSha256) {
          throw new AdminError(409, 'Работа с таким именем уже есть. Переименуйте файл; восстановить можно только тот же оригинал.');
        }
      }
      try { await link(temporary, path.join(directory, filename)); }
      catch (error) {
        if (error.code === 'EEXIST') throw new AdminError(409, `Файл «${filename}» уже существует`);
        throw error;
      }
      return { filename };
    } finally {
      await rm(temporary, { force: true });
    }
  }

  return {
    name: 'local-portfolio-admin',
    apply: 'serve',
    hotUpdate(context) {
      const file = path.resolve(context.file);
      if (file !== portfolioPath && file !== manifestPath && !isOriginal(file)) return;
      // Vite's full-reload payload is not path selective for '/'. A custom event
      // is consumed only by the public entry, keeping the editor and its draft alive.
      if (this.environment?.name === 'client' && !isOriginal(file)) {
        for (const module of context.modules) this.environment.moduleGraph.invalidateModule(module);
        if (deleting) return [];
        context.server.ws.send({ type: 'custom', event: 'portfolio:updated', data: {} });
        if (file === manifestPath) context.server.ws.send({ type: 'custom', event: 'admin:catalog-changed', data: {} });
      }
      return [];
    },
    configureServer(server) {
      let catalogueTimer;
      let closed = false;
      const changed = file => {
        if (!isOriginal(file)) return;
        clearTimeout(catalogueTimer);
        catalogueTimer = setTimeout(async () => {
          try {
            await state();
            if (!closed) {
              server.ws.send({ type: 'custom', event: 'admin:catalog-changed', data: {} });
            }
          } catch (error) {
            server.config.logger.error(`Не удалось обновить каталог: ${error.message}`);
          }
        }, 200);
      };
      server.watcher.on('add', changed).on('unlink', changed).on('change', changed);
      server.httpServer?.once('close', () => {
        closed = true;
        clearTimeout(catalogueTimer);
        server.watcher.off('add', changed).off('unlink', changed).off('change', changed);
        child?.kill();
      });
      // Refresh stale rows even before the first editor request.
      void state().catch(error => server.config.logger.error(`Не удалось прочитать каталог: ${error.message}`));

      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url || '/', 'http://localhost');
        const adminPage = url.pathname === '/admin' || url.pathname === '/admin/';
        if (!adminPage && !url.pathname.startsWith('/__admin/api/')) return next();
        void (async () => {
          if (adminPage) {
            if (request.method !== 'GET' && request.method !== 'HEAD') throw new AdminError(405, 'Метод не поддерживается');
            const html = await server.transformIndexHtml('/admin', await readFile(path.join(root, 'dev/admin/index.html'), 'utf8'));
            response.setHeader('Content-Type', 'text/html; charset=utf-8');
            response.setHeader('Cache-Control', 'no-store');
            response.end(request.method === 'HEAD' ? undefined : html);
            return;
          }
          if (request.method !== 'GET') checkOrigin(request);
          if (url.pathname === '/__admin/api/state') {
            if (request.method === 'GET') return json(response, 200, await state());
            if (request.method === 'PUT') {
              const input = await readJson(request);
              const acceptedState = await catalogTask(async () => {
                const sources = await discover();
                const accepted = await store.save(input, sources);
                return stateUnlocked(sources, accepted);
              });
              return json(response, 200, acceptedState);
            }
            throw new AdminError(405, 'Метод не поддерживается');
          }
          const deletion = url.pathname.match(/^\/__admin\/api\/reels\/([^/]+)$/);
          if (deletion) {
            if (request.method !== 'DELETE') throw new AdminError(405, 'Метод не поддерживается');
            const input = await readJson(request);
            let id;
            try { id = decodeURIComponent(deletion[1]); }
            catch { throw new AdminError(400, 'Некорректный ID ролика'); }
            const deletedState = await catalogTask(async () => {
              if (job.running) throw new AdminError(409, 'Дождитесь завершения подготовки видео перед удалением');
              const sources = await discover();
              deleting = true;
              try {
                const accepted = await store.remove(id, input, sources);
                return await stateUnlocked(accepted.sources, accepted.portfolio);
              } finally {
                deleting = false;
                server.ws.send({ type: 'custom', event: 'admin:catalog-changed', data: {} });
                server.ws.send({ type: 'custom', event: 'portfolio:updated', data: {} });
              }
            });
            return json(response, 200, deletedState);
          }
          if (url.pathname === '/__admin/api/upload'  && request.method === 'POST') return json(response, 201, await catalogTask(() => upload(request, url)));
          if (url.pathname === '/__admin/api/prepare' && request.method === 'POST') {
            const preparingState = await catalogTask(async () => {
              prepare();
              return stateUnlocked();
            });
            return json(response, 202, preparingState);
          }
          throw new AdminError(404, 'Запрос не найден');
        })().catch(error => {
          if (response.writableEnded || response.destroyed) return;
          json(response, error instanceof AdminError ? error.status : 500, { error: error.message || 'Ошибка панели' });
        });
      });
    },
  };
}
