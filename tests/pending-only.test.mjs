import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../scripts/prepare-videos.mjs', import.meta.url));

test('admin preparation keeps ready records and originals, processes only new videos and becomes a no-op', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'reels-pending-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const originals = path.join(root, 'public/videos');
  const web = path.join(originals, 'web');
  const manifest = path.join(web, 'manifest.json');
  const prepare = () => execFileSync(process.execPath, [cli, '--root', root, '--pending-only'], { encoding: 'utf8' });
  await mkdir(web, { recursive: true });
  await mkdir(path.join(root, 'scripts'));
  // Opaque fixtures satisfy the catalogue but cannot pass a deep hash or codec check.
  const source = { id: 'existing', source: 'old.mp4', output: 'old-web.mp4' };
  const existing = { ...source, outputSha256: 'a'.repeat(64), outputBytes: 3,
    audioCodec: 'aac', audioOutput: 'old.m4a', audioBytes: 3, custom: 'preserve' };
  await writeFile(path.join(root, 'scripts/video-sources.json'), JSON.stringify([source]));
  await writeFile(manifest, JSON.stringify({ encoding: { version: 0 }, videos: [existing] }));
  await writeFile(path.join(web, source.output), 'old');
  await writeFile(path.join(web, existing.audioOutput), 'aac');
  await writeFile(path.join(originals, source.source), 'leave this alone');
  for (const name of ['new-one.mp4', 'new-two.mp4']) {
    execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=s=64x96:r=10:d=0.2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(originals, name)]);
  }
  const logs = prepare();
  assert.match(logs, /Prepared 2 videos/);
  assert.doesNotMatch(logs, /existing|Unchanged|old.mp4/);
  const { videos } = JSON.parse(await readFile(manifest, 'utf8'));
  assert.equal(videos.length, 3);
  assert.deepEqual(videos[0], { ...existing, encoding: { version: 0 } });
  assert.equal(await readFile(path.join(originals, source.source), 'utf8'), 'leave this alone');
  for (const row of videos.slice(1)) {
    await access(path.join(web, row.output));
    await access(path.join(web, row.audioOutput));
    await assert.rejects(access(path.join(originals, row.source)), { code: 'ENOENT' });
  }
  const before = await stat(manifest);
  assert.match(prepare(), /Нет видео для подготовки/);
  assert.equal((await stat(manifest)).ino, before.ino);
});
