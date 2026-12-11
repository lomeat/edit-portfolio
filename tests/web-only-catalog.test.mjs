import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, truncate } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';
import { localAdminPlugin } from '../dev/admin-plugin.mjs';
import { discoverVideoSources } from '../scripts/discover-videos.mjs';
import { inspectMediaFiles, webOutputName, webSourceUrl } from '../scripts/media-files.mjs';
import { createPortfolioStore } from '../scripts/portfolio-store.mjs';

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'portfolio-web-only-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const dir of ['scripts', 'src/data', 'public/videos/web']) await mkdir(path.join(root, dir), { recursive: true });
  const source = { id: 'one', source: 'Оскар # 100%?.mov', output: 'old.mp4' };
  const record = { ...source, outputSha256: 'a'.repeat(64), outputBytes: 3, audioCodec: 'aac' };
  const portfolio = { revision: 1, options: { authors: [], categories: [], tags: [] }, reels: [{ id: 'one', src: webSourceUrl(source.output), title: 'Ручное', author: 'Автор', categories: ['тип'], tags: ['метка'], difficulty: 'сложный', descriptionMarkdown: '**текст**' }] };
  const json = (file, value) => writeFile(path.join(root, file), JSON.stringify(value));
  await json('scripts/video-sources.json', [source]);
  await json('public/videos/web/manifest.json', { videos: [record] });
  await json('src/data/portfolio.json', portfolio);
  await writeFile(path.join(root, 'public/videos/web', source.output), 'web');
  await writeFile(path.join(root, 'public/videos/web/old.aaaaaaaaaaaa.m4a'), 'aac');
  return { root, source, record, portfolio, json };
}

test('known web rows survive missing originals and recover registry without adding arbitrary orphans', async t => {
  const f = await fixture(t);
  await writeFile(path.join(f.root, 'public/videos/web/orphan.mp4'), 'unrelated');
  await f.json('scripts/video-sources.json', []);
  assert.deepEqual(await discoverVideoSources(f.root), [f.source]);
  const stored = await createPortfolioStore(f.root).read(await discoverVideoSources(f.root));
  assert.deepEqual(stored, f.portfolio);
  await rm(path.join(f.root, 'public/videos/web/old.mp4'));
  assert.deepEqual(await discoverVideoSources(f.root), []);
  assert.deepEqual((await createPortfolioStore(f.root).read([])).reels, []);
});

test('registry-known web without a manifest row retains metadata but is not prepared', async t => {
  const f = await fixture(t);
  await f.json('public/videos/web/manifest.json', { videos: [] });
  await writeFile(path.join(f.root, 'public/videos/web/orphan.mp4'), 'unrelated');
  const sources = await discoverVideoSources(f.root);
  assert.deepEqual(sources, [f.source]);
  assert.deepEqual(await createPortfolioStore(f.root).read(sources), f.portfolio);
  assert.deepEqual(await inspectMediaFiles(f.root, f.source, undefined), { originalExists: false, webExists: true, prepared: false });
});

test('prepared checks physical MP4, strict size limit and matching AAC without needing original', async t => {
  const f = await fixture(t);
  assert.deepEqual(await inspectMediaFiles(f.root, f.source, f.record), { originalExists: false, webExists: true, prepared: true });
  await rm(path.join(f.root, 'public/videos/web/old.aaaaaaaaaaaa.m4a'));
  assert.equal((await inspectMediaFiles(f.root, f.source, f.record)).prepared, false);
  await writeFile(path.join(f.root, 'public/videos/web/old.aaaaaaaaaaaa.m4a'), 'aac');
  assert.equal((await inspectMediaFiles(f.root, f.source, { ...f.record, audioBytes: 4 })).prepared, false);
  await truncate(path.join(f.root, 'public/videos/web/old.mp4'), 50_000_000);
  assert.equal((await inspectMediaFiles(f.root, f.source, { ...f.record, outputBytes: 50_000_000 })).prepared, false);
  await rm(path.join(f.root, 'public/videos/web/old.mp4'));
  assert.equal((await inspectMediaFiles(f.root, f.source, f.record)).webExists, false);
});

test('admin state reports physical preparation and source existence independently', async t => {
  const f = await fixture(t);
  let middleware;
  const httpServer = new EventEmitter();
  const errors = [];
  localAdminPlugin(f.root).configureServer({
    watcher: new EventEmitter(), httpServer, config: { logger: { error(error) { errors.push(error); } } },
    middlewares: { use(handler) { middleware = handler; } }, ws: { send() {} },
  });
  t.after(() => httpServer.emit('close'));
  const state = () => new Promise(resolve => middleware(
    { url: '/__admin/api/state', method: 'GET', headers: {} },
    { setHeader() {}, end(body) { resolve(JSON.parse(body)); } }, () => assert.fail('API passed through'),
  ));
  assert.deepEqual((await state()).media, [{ id: 'one', src: webSourceUrl('old.mp4'), source: f.source.source, originalExists: false, prepared: true }]);
  await writeFile(path.join(f.root, 'public/videos', f.source.source), 'original');
  await rm(path.join(f.root, 'public/videos/web/old.mp4'));
  assert.deepEqual((await state()).media, [{ id: 'one', src: webSourceUrl('old.mp4'), source: f.source.source, originalExists: true, prepared: false }]);
  assert.deepEqual(errors, []);
});

test('upload cannot replace an unrelated web-only work and allows restoring the identical original', async t => {
  const f = await fixture(t);
  await f.json('public/videos/web/manifest.json', { videos: [{ ...f.record, sourceSha256: createHash('sha256').update('original').digest('hex') }] });
  let middleware;
  const httpServer = new EventEmitter();
  localAdminPlugin(f.root).configureServer({
    watcher: new EventEmitter(), httpServer, config: { logger: { error(error) { assert.fail(error); } } },
    middlewares: { use(handler) { middleware = handler; } }, ws: { send() {} },
  });
  t.after(() => httpServer.emit('close'));
  const upload = bytes => new Promise(resolve => {
    const request = Object.assign(Readable.from([bytes]), { url: '/__admin/api/upload?filename='+encodeURIComponent(f.source.source), method: 'POST', headers: {} });
    const response = { setHeader() {}, end(body) { resolve({ status: response.statusCode, body: JSON.parse(body) }); } };
    middleware(request, response, () => assert.fail('API passed through'));
  });
  const rejected = await upload('different work');
  assert.equal(rejected.status, 409);
  assert.match(rejected.body.error, /Переименуйте/);
  assert.equal((await inspectMediaFiles(f.root, f.source, f.record)).originalExists, false);
  assert.equal((await upload('original')).status, 201);
  assert.equal((await inspectMediaFiles(f.root, f.source, f.record)).originalExists, true);
});

test('human names keep readable JSON and encoded URLs; collisions get stable suffixes', async t => {
  const f = await fixture(t);
  assert.equal(webOutputName(f.source.source), 'Оскар # 100%?.mp4');
  assert.equal(webSourceUrl(webOutputName(f.source.source)), '/videos/web/'+encodeURIComponent('Оскар # 100%?.mp4'));
  for (const name of ['new.mov', 'new.mp4']) await writeFile(path.join(f.root, 'public/videos', name), name);
  const discovered = await discoverVideoSources(f.root);
  const added = discovered.filter(source => source.id !== 'one');
  assert.equal(added[0].output, 'new.mp4');
  assert.equal(added[1].output, webOutputName(added[1].source, added[1].id));
  assert.deepEqual(await discoverVideoSources(f.root), discovered);
  assert.throws(() => webOutputName('../outside.mov'));
  assert.throws(() => webSourceUrl('../outside.mp4'));
});

test('discovery never changes existing paths; store accepts only physical new output and preserves metadata', async t => {
  const f = await fixture(t);
  assert.equal((await discoverVideoSources(f.root))[0].output, 'old.mp4');
  const store = createPortfolioStore(f.root);
  const next = { ...f.source, output: webOutputName(f.source.source) };
  assert.deepEqual(await store.read([next]), f.portfolio);
  await writeFile(path.join(f.root, 'public/videos/web', next.output), 'web');
  const saved = await store.read([next]);
  assert.equal(saved.revision, 2);
  assert.deepEqual(saved.reels[0], { ...f.portfolio.reels[0], src: webSourceUrl(next.output) });
});

test('symlink copies and traversal registry paths never become active known media', async t => {
  const f = await fixture(t);
  await rm(path.join(f.root, 'public/videos/web/old.mp4'));
  await writeFile(path.join(f.root, 'outside.mp4'), 'outside');
  await symlink(path.join(f.root, 'outside.mp4'), path.join(f.root, 'public/videos/web/old.mp4'));
  assert.equal((await inspectMediaFiles(f.root, f.source, f.record)).prepared, false);
  assert.deepEqual(await discoverVideoSources(f.root), []);
  await f.json('scripts/video-sources.json', [{ ...f.source, output: '../outside.mp4' }]);
  await assert.rejects(discoverVideoSources(f.root), /Небезопасная/);
});
