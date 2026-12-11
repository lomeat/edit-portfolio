import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { prepareVideos } from '../scripts/prepare-videos.mjs';
import { webOutputName, webSourceUrl } from '../scripts/media-files.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'reels-web-media-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const directory of ['scripts', 'src/data', 'public/videos/web']) await mkdir(path.join(root, directory), { recursive: true });
  const source = 'Тест #50% ?.mp4';
  const output = webOutputName(source);
  await writeFile(path.join(root, 'scripts/video-sources.json'), JSON.stringify([{ id: 'test', source, output }]));
  await writeFile(path.join(root, 'src/data/portfolio.json'), JSON.stringify({ revision: 99, reels: [{ id: 'test', src: webSourceUrl(output), title: 'Пользовательская правка' }], options: { tags: ['сохранить'] } }));
  execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=c=red:s=64x96:r=10:d=0.4', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '0.4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(root, 'public/videos', source)]);
  return { root, source, output, directory: path.join(root, 'public/videos/web') };
}
async function manifest(f) { return JSON.parse(await readFile(path.join(f.directory, 'manifest.json'), 'utf8')); }

test('prepare verifies checkpoint and AAC before default source cleanup; web-only repair reuses MP4', async t => {
  const f = await fixture(t);
  await prepareVideos(f.root, { keepOriginals: true });
  assert.ok((await stat(path.join(f.root, 'public/videos', f.source))).size > 0);
  const first = (await manifest(f)).videos[0];
  assert.equal(first.src, webSourceUrl(f.output));
  assert.ok(first.audioSha256);
  const before = await readFile(path.join(f.directory, f.output));
  await prepareVideos(f.root);
  await assert.rejects(stat(path.join(f.root, 'public/videos', f.source)), { code: 'ENOENT' });
  await rm(path.join(f.directory, first.audioOutput));
  await prepareVideos(f.root);
  assert.deepEqual(await readFile(path.join(f.directory, f.output)), before);
  assert.ok((await stat(path.join(f.directory, first.audioOutput))).size > 0);
  assert.equal((await manifest(f)).videos[0].outputSha256, first.outputSha256);
});

test('malformed matching-hash web copy never causes cleanup or successful web-only reuse', async t => {
  const f = await fixture(t);
  await prepareVideos(f.root, { keepOriginals: true });
  const data = await manifest(f);
  const bad = Buffer.from('not an MP4');
  await writeFile(path.join(f.directory, f.output), bad);
  Object.assign(data.videos[0], { outputBytes: bad.length, outputSha256: digest(bad) });
  await writeFile(path.join(f.directory, 'manifest.json'), JSON.stringify(data));
  await assert.rejects(prepareVideos(f.root));
  assert.ok((await stat(path.join(f.root, 'public/videos', f.source))).size > 0);
  await rm(path.join(f.root, 'public/videos', f.source));
  await assert.rejects(prepareVideos(f.root));
});

test('invalid separate AAC is repaired and verified before original cleanup', async t => {
  const f = await fixture(t);
  await prepareVideos(f.root, { keepOriginals: true });
  const row = (await manifest(f)).videos[0];
  await writeFile(path.join(f.directory, row.audioOutput), 'malformed AAC');
  await prepareVideos(f.root);
  await assert.rejects(stat(path.join(f.root, 'public/videos', f.source)), { code: 'ENOENT' });
  assert.notEqual(await readFile(path.join(f.directory, row.audioOutput), 'utf8'), 'malformed AAC');
});

test('preparing an existing ID-named copy preserves output path and bytes through source cleanup', async t => {
  const f = await fixture(t);
  const output = 'existing-short-id.mp4';
  await writeFile(path.join(f.root, 'scripts/video-sources.json'), JSON.stringify([{ id: 'test', source: f.source, output }]));
  await prepareVideos(f.root, { keepOriginals: true });
  const before = await readFile(path.join(f.directory, output));
  const row = (await manifest(f)).videos[0];
  assert.equal(row.output, output);
  await prepareVideos(f.root);
  assert.equal((await manifest(f)).videos[0].output, output);
  assert.equal((await manifest(f)).videos[0].src, webSourceUrl(output));
  assert.deepEqual(await readFile(path.join(f.directory, output)), before);
  assert.equal(JSON.parse(await readFile(path.join(f.root, 'scripts/video-sources.json')))[0].output, output);
  await assert.rejects(stat(path.join(f.root, 'public/videos', f.source)), { code: 'ENOENT' });
});
