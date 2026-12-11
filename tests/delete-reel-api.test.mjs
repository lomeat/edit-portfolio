import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { localAdminPlugin } from '../dev/admin-plugin.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'portfolio-delete-api-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const dir of ['public/videos/web', 'scripts', 'src/data']) await fs.mkdir(path.join(root, dir), { recursive: true });
  const sources = ['one', 'two'].map(id => ({ id, source: `${id}.mp4`, output: `${id}.mp4` }));
  const portfolio = { revision: 1, options: { authors: ['Автор'], categories: [], tags: [] }, reels: sources.map(s => ({ ...s, src: `/videos/web/${s.output}`, title: s.id, author: 'Автор', categories: [], tags: [], descriptionMarkdown: '' })) };
  for (const s of sources) {
    await fs.writeFile(path.join(root, 'public/videos', s.source), 'original');
    await fs.writeFile(path.join(root, 'public/videos/web', s.output), 'web');
  }
  await fs.writeFile(path.join(root, 'scripts/video-sources.json'), JSON.stringify(sources));
  await fs.writeFile(path.join(root, 'src/data/portfolio.json'), JSON.stringify(portfolio));
  await fs.writeFile(path.join(root, 'public/videos/web/manifest.json'), JSON.stringify({ videos: sources }));
  let middleware;
  const sent = [], errors = [];
  const watcher = new EventEmitter(), httpServer = new EventEmitter();
  const plugin = localAdminPlugin(root);
  plugin.configureServer({ watcher, httpServer, config: { logger: { error(message) { errors.push(message); } } }, middlewares: { use(value) { middleware = value; } }, ws: { send(event) { sent.push(event); } } });
  t.after(() => httpServer.emit('close'));
  function call(method, url, body, extraHeaders = {}) {
    return new Promise((resolve, reject) => {
      const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
      Object.assign(request, { method, url, headers: { host: 'localhost', 'content-type': 'application/json', origin: 'http://localhost', ...extraHeaders } });
      const response = { statusCode: 200, writableEnded: false, destroyed: false, setHeader() {}, end(value) { this.writableEnded = true; resolve({ status: this.statusCode, body: JSON.parse(value) }); } };
      middleware(request, response, () => reject(new Error('Unexpected next')));
    });
  }
  return { root, sent, errors, watcher, call };
}

test('DELETE API enforces confirmation/origin/revision and returns the new state without resurrection', async t => {
  const f = await fixture(t);
  assert.equal((await f.call('DELETE', '/__admin/api/reels/one', { revision: 1, confirm: false })).status, 400);
  assert.equal((await f.call('DELETE', '/__admin/api/reels/one', { revision: 1, confirm: true }, { origin: 'https://other.invalid' })).status, 403);
  assert.equal((await f.call('DELETE', '/__admin/api/reels/one', { revision: 0, confirm: true })).status, 409);
  const deleted = await f.call('DELETE', '/__admin/api/reels/one', { revision: 1, confirm: true });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.revision, 2);
  assert.deepEqual(deleted.body.reels.map(v => v.id), ['two']);
  assert.deepEqual(deleted.body.media.map(v => v.id), ['two']);
  f.watcher.emit('unlink', path.join(f.root, 'public/videos/one.mp4'));
  const fresh = await f.call('GET', '/__admin/api/state');
  assert.deepEqual(fresh.body.reels.map(v => v.id), ['two']);
  assert(f.sent.some(event => event.event === 'portfolio:updated'));
  assert(f.sent.some(event => event.event === 'admin:catalog-changed'));
  assert.deepEqual(f.errors, []);
  assert.equal((await f.call('DELETE', '/__admin/api/reels/one', { revision: 2, confirm: true })).status, 404);
});
