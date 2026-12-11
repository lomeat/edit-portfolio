import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createPortfolioStore } from '../scripts/portfolio-store.mjs';
import { preparationLockPath } from '../scripts/delete-reel.mjs';
import { discoverVideoSources } from '../scripts/discover-videos.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'portfolio-delete-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const dir of ['public/videos/web', 'scripts', 'src/data']) await fs.mkdir(path.join(root, dir), { recursive: true });
  const sources = ['one', 'two'].map(id => ({ id, source: `${id}.mov`, output: `${id}.mp4` }));
  const portfolio = { revision: 1, options: { authors: ['Автор'], categories: ['влог'], tags: ['цвет'] }, reels: sources.map(s => ({ id: s.id, src: `/videos/web/${s.output}`, title: s.id, author: 'Автор', categories: ['влог'], tags: ['цвет'], difficulty: 'средний', descriptionMarkdown: '**Сохранить**' })) };
  const manifest = { encoding: { version: 1 }, videos: sources.map(s => ({ ...s, outputSha256: 'a'.repeat(64) })) };
  const files = {
    'scripts/video-sources.json': JSON.stringify(sources),
    'src/data/portfolio.json': JSON.stringify(portfolio),
    'public/videos/web/manifest.json': JSON.stringify(manifest),
    'public/videos/one.mov': 'original one', 'public/videos/two.mov': 'original two',
    'public/videos/web/one.mp4': 'video one', 'public/videos/web/two.mp4': 'video two',
    'public/videos/web/one.aaaaaaaaaaaa.m4a': 'current audio',
    'public/videos/web/one.bbbbbbbbbbbb.m4a': 'historical audio',
    'public/videos/web/two.aaaaaaaaaaaa.m4a': 'other audio',
    'public/videos/web/one.unrelated.m4a': 'keep unrelated',
    'public/videos/web/one-extra.aaaaaaaaaaaa.m4a': 'keep similar name',
  };
  for (const [file, contents] of Object.entries(files)) await fs.writeFile(path.join(root, file), contents);
  return { root, sources, portfolio, files, store: createPortfolioStore(root) };
}
const remove = (f, options, input = { revision: 1, confirm: true }, id = 'one') => f.store.remove(id, input, f.sources, options);
test('a web-only reel can be deleted and discovery cannot resurrect it', async t => {
  const f = await fixture(t);
  await fs.rm(path.join(f.root, 'public/videos/one.mov'));
  const sources = await discoverVideoSources(f.root);
  assert(sources.some(source => source.id === 'one'));
  const result = await f.store.remove('one', { revision: 1, confirm: true }, sources);
  assert.deepEqual(result.sources.map(source => source.id), ['two']);
  assert.deepEqual((await discoverVideoSources(f.root)).map(source => source.id), ['two']);
  await assert.rejects(fs.stat(path.join(f.root, 'public/videos/web/one.mp4')), { code: 'ENOENT' });
});
async function snapshot(f) {
  for (const [file, contents] of Object.entries(f.files)) assert.equal(await fs.readFile(path.join(f.root, file), 'utf8'), contents, file);
}

test('confirmed deletion removes only the selected source, MP4, all its AAC versions and records', async t => {
  const f = await fixture(t);
  const result = await remove(f);
  assert.equal(result.portfolio.revision, 2);
  assert.deepEqual(result.portfolio.reels, [f.portfolio.reels[1]]);
  assert.deepEqual(result.portfolio.options, f.portfolio.options);
  assert.deepEqual(result.sources, [f.sources[1]]);
  for (const file of ['public/videos/one.mov', 'public/videos/web/one.mp4', 'public/videos/web/one.aaaaaaaaaaaa.m4a', 'public/videos/web/one.bbbbbbbbbbbb.m4a']) {
    await assert.rejects(fs.stat(path.join(f.root, file)), { code: 'ENOENT' });
  }
  for (const file of ['public/videos/two.mov', 'public/videos/web/two.mp4', 'public/videos/web/two.aaaaaaaaaaaa.m4a', 'public/videos/web/one.unrelated.m4a', 'public/videos/web/one-extra.aaaaaaaaaaaa.m4a']) assert.equal(await fs.readFile(path.join(f.root, file), 'utf8'), f.files[file]);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.root, 'public/videos/web/manifest.json'))).videos.map(v => v.id), ['two']);
  assert.deepEqual(await f.store.read(await discoverVideoSources(f.root)), result.portfolio);
  assert(!(await fs.readdir(f.root)).some(name => name.startsWith('.reels-delete-')));
});

test('confirmation, current revision and a known safe ID are required before deletion', async t => {
  const f = await fixture(t);
  await assert.rejects(remove(f, undefined, { revision: 1, confirm: false }), error => error.status === 400);
  await assert.rejects(remove(f, undefined, { revision: 0, confirm: true }), error => error.status === 409);
  await assert.rejects(remove(f, undefined, { revision: 1, confirm: true }, '../one'), error => error.status === 400);
  await assert.rejects(remove(f, undefined, { revision: 1, confirm: true }, 'unknown'), error => error.status === 404);
  await snapshot(f);
});

test('shared originals or outputs cannot be deleted with a single reel', async t => {
  for (const field of ['source', 'output']) {
    const f = await fixture(t);
    f.sources[1][field] = f.sources[0][field];
    await fs.writeFile(path.join(f.root, 'scripts/video-sources.json'), JSON.stringify(f.sources));
    await assert.rejects(remove(f), error => error.status === 409);
    assert.equal(await fs.readFile(path.join(f.root, 'public/videos/one.mov'), 'utf8'), 'original one');
    assert.equal(await fs.readFile(path.join(f.root, 'public/videos/web/one.mp4'), 'utf8'), 'video one');
  }
});

test('registry traversal and symlink media are rejected without touching outside files', async t => {
  const f = await fixture(t);
  const outside = path.join(f.root, 'outside.mov'); await fs.writeFile(outside, 'outside');
  f.sources[0].source = '../outside.mov';
  await fs.writeFile(path.join(f.root, 'scripts/video-sources.json'), JSON.stringify(f.sources));
  await assert.rejects(remove(f), error => error.status === 400);
  f.sources[0].source = 'one.mov';
  await fs.writeFile(path.join(f.root, 'scripts/video-sources.json'), JSON.stringify(f.sources));
  await fs.rm(path.join(f.root, 'public/videos/one.mov'));
  await fs.symlink(outside, path.join(f.root, 'public/videos/one.mov'));
  await assert.rejects(remove(f), error => error.status === 400);
  assert.equal(await fs.readFile(outside, 'utf8'), 'outside');
  assert.equal((await fs.lstat(path.join(f.root, 'public/videos/one.mov'))).isSymbolicLink(), true);
});

test('an external CLI preparation lock blocks deletion with the same normalized root path', async t => {
  const f = await fixture(t);
  const lock = preparationLockPath(f.root + '/');
  assert.equal(lock, preparationLockPath(f.root));
  await fs.writeFile(lock, String(process.pid), { flag: 'wx' });
  t.after(() => fs.rm(lock, { force: true }));
  await assert.rejects(remove(f), error => error.status === 409);
  await snapshot(f);
});

test('a metadata write failure rolls all JSON and staged media back exactly', async t => {
  const f = await fixture(t);
  let injected = false;
  const io = { ...fs, async rename(from, to) {
    if (!injected && to === path.join(f.root, 'public/videos/web/manifest.json')) {
      injected = true; throw Object.assign(new Error('simulated manifest failure'), { code: 'EIO' });
    }
    return fs.rename(from, to);
  } };
  await assert.rejects(remove(f, { io }), /simulated manifest failure/);
  assert(injected);
  await snapshot(f);
  assert(!(await fs.readdir(f.root)).some(name => name.startsWith('.reels-delete-')));
});

test('post-commit cleanup failure is reported and retains a recoverable staging journal', async t => {
  const f = await fixture(t);
  const io = { ...fs, async rm(filename, options) {
    if (path.basename(filename).startsWith('.reels-delete-') && options?.recursive) throw Object.assign(new Error('cleanup denied'), { code: 'EACCES' });
    return fs.rm(filename, options);
  } };
  await assert.rejects(remove(f, { io }), error => error.status === 500 && error.message.includes('временные файлы'));
  const saved = JSON.parse(await fs.readFile(path.join(f.root, 'src/data/portfolio.json')));
  assert.deepEqual(saved.reels.map(v => v.id), ['two']);
  const stage = (await fs.readdir(f.root)).find(name => name.startsWith('.reels-delete-'));
  assert(stage);
  const journal = JSON.parse(await fs.readFile(path.join(f.root, stage, 'recovery.json')));
  assert.equal(journal.id, 'one');
  assert.equal(await fs.readFile(path.join(f.root, stage, 'asset-0'), 'utf8'), 'original one');
});

test('a symlink media directory cannot redirect deletion outside the expected tree', async t => {
  const f = await fixture(t);
  const web = path.join(f.root, 'public/videos/web');
  const outsideWeb = path.join(f.root, 'elsewhere');
  await fs.rename(web, outsideWeb); await fs.symlink(outsideWeb, web);
  await assert.rejects(remove(f), error => error.status === 400);
  assert.equal(await fs.readFile(path.join(outsideWeb, 'one.mp4'), 'utf8'), 'video one');
  assert.equal(await fs.readFile(path.join(f.root, 'public/videos/one.mov'), 'utf8'), 'original one');
});
