import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { discoverVideoSources } from '../scripts/discover-videos.mjs';
import { createPortfolioStore } from '../scripts/portfolio-store.mjs';
import { localAdminPlugin } from '../dev/admin-plugin.mjs';

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'portfolio-live-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const dir of ['scripts', 'src/data', 'public/videos/web']) await mkdir(path.join(root, dir), { recursive: true });
  const sources = ['one', 'two'].map(id => ({ id, source: `${id}.mp4`, output: `${id}.mp4` }));
  const portfolio = {
    revision: 1,
    options: { authors: ['Ручной автор'], categories: ['интервью'], tags: ['цвет'] },
    reels: sources.map(source => ({ id: source.id, src: `/videos/web/${source.output}`, title: `Ручное название ${source.id}`, author: 'Ручной автор', categories: ['интервью'], tags: ['цвет'], difficulty: 'сложный', descriptionMarkdown: '**Не менять**' })),
  };
  await writeFile(path.join(root, 'scripts/video-sources.json'), JSON.stringify(sources));
  await writeFile(path.join(root, 'src/data/portfolio.json'), JSON.stringify(portfolio));
  await writeFile(path.join(root, 'public/videos/web/manifest.json'), JSON.stringify({ videos: sources.map(source => ({ ...source, src: `/videos/web/${source.output}` })) }));
  for (const source of sources) {
    await writeFile(path.join(root, 'public/videos', source.source), source.id);
    await writeFile(path.join(root, 'public/videos/web', source.output), 'prepared');
  }
  return { root, sources, portfolio, store: createPortfolioStore(root) };
}

test('removing an original preserves its catalogue rows and all metadata while known web exists', async t => {
  const { root, portfolio, store } = await fixture(t);
  await rm(path.join(root, 'public/videos/one.mp4'));
  const sources = await discoverVideoSources(root);
  assert.deepEqual(sources.map(source => source.id), ['one', 'two']);
  const current = await store.read(sources);
  assert.equal(current.revision, 1);
  assert.deepEqual(current.reels, portfolio.reels);
  assert.deepEqual(current.options, portfolio.options);
  assert.deepEqual(JSON.parse(await readFile(path.join(root, 'scripts/video-sources.json'), 'utf8')), sources);
  assert.equal(await readFile(path.join(root, 'public/videos/web/one.mp4'), 'utf8'), 'prepared');
  assert.deepEqual(await store.read(await discoverVideoSources(root)), current);
});

test('a stale save cannot resurrect an original removed during editing', async t => {
  const { root, store, portfolio } = await fixture(t);
  await rm(path.join(root, 'public/videos/two.mp4'));
  await rm(path.join(root, 'public/videos/web/two.mp4'));
  await assert.rejects(store.save(portfolio, await discoverVideoSources(root)), error => error.status === 409);
  const current = await store.read(await discoverVideoSources(root));
  assert.deepEqual(current.reels.map(reel => reel.id), ['one']);
  assert.equal(current.reels[0].title, portfolio.reels[0].title);
});

test('metadata HMR invalidates public data and sends custom events without reloading the editor', async t => {
  const { root } = await fixture(t);
  const sent = [];
  const invalidated = [];
  const plugin = localAdminPlugin(root);
  const environment = { name: 'client', moduleGraph: { invalidateModule(module) { invalidated.push(module); } } };
  const server = { ws: { send(event) { sent.push(event); } } };
  const module = { id: 'portfolio' };
  assert.deepEqual(plugin.hotUpdate.call({ environment }, { file: path.join(root, 'src/data/portfolio.json'), modules: [module], server }), []);
  assert.deepEqual(invalidated, [module]);
  assert.deepEqual(sent.map(event => event.event), ['portfolio:updated']);
  assert(sent.every(event => event.type === 'custom'));
  sent.length = 0;
  assert.deepEqual(plugin.hotUpdate.call({ environment }, { file: path.join(root, 'public/videos/web/manifest.json'), modules: [], server }), []);
  assert.deepEqual(sent.map(event => event.event), ['portfolio:updated', 'admin:catalog-changed']);
  assert.equal(plugin.hotUpdate.call({ environment }, { file: path.join(root, 'dev/admin/main.tsx'), modules: [], server }), undefined);
});

test('original folder changes refresh catalogue state and notify the editor without page reload', async t => {
  const { root } = await fixture(t);
  const watcher = new EventEmitter();
  const httpServer = new EventEmitter();
  const sent = [];
  const errors = [];
  const server = { watcher, httpServer, config: { logger: { error(error) { errors.push(error); } } }, middlewares: { use() {} }, ws: { send(event) { sent.push(event); } } };
  localAdminPlugin(root).configureServer(server);
  t.after(() => httpServer.emit('close'));
  await rm(path.join(root, 'public/videos/one.mp4'));
  await writeFile(path.join(root, 'public/videos/new.mov'), 'new media');
  const done = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('No catalogue notification')), 2000);
    server.ws.send = event => {
      sent.push(event);
      if (event.event === 'admin:catalog-changed') { clearTimeout(timeout); resolve(); }
    };
  });
  watcher.emit('unlink', path.join(root, 'public/videos/one.mp4'));
  watcher.emit('add', path.join(root, 'public/videos/new.mov'));
  await done;
  const current = JSON.parse(await readFile(path.join(root, 'src/data/portfolio.json'), 'utf8'));
  assert(current.reels.some(reel => reel.id === 'one'));
  assert(current.reels.some(reel => reel.title === 'New'));
  assert(current.reels.some(reel => reel.id === 'two'));
  assert(sent.every(event => event.type === 'custom'));
  assert.deepEqual(errors, []);
});
