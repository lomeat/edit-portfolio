import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { discoverVideoSources, suggestMetadata } from '../scripts/discover-videos.mjs';

test('renamed originals preserve their published identifiers and new formats get stable IDs', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'portfolio-discovery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'scripts'), { recursive: true });
  await mkdir(path.join(root, 'public/videos/web'), { recursive: true });
  const bytes = 'unchanged original content';
  await writeFile(path.join(root, 'public/videos/renamed.mp4'), bytes);
  await writeFile(path.join(root, 'public/videos/new.mov'), 'new media');
  const original = [{ id: 'existing', source: 'old.mp4', output: 'existing.mp4' }];
  await writeFile(path.join(root, 'scripts/video-sources.json'), JSON.stringify(original));
  await writeFile(path.join(root, 'public/videos/web/manifest.json'), JSON.stringify({ videos: [{ id: 'existing', sourceSha256: createHash('sha256').update(bytes).digest('hex') }] }));
  const first = await discoverVideoSources(root);
  const second = await discoverVideoSources(root);
  assert.deepEqual(first, second);
  assert.deepEqual(first[0], { id: 'existing', source: 'renamed.mp4', output: 'existing.mp4' });
  assert.match(first[1].id, /^video-[a-f0-9]{12}$/);
  assert.equal(first[1].source, 'new.mov');
  assert.deepEqual(JSON.parse(await readFile(path.join(root, 'scripts/video-sources.json'), 'utf8')), first);
});

test('explicit filename metadata is normalized without inventing performed work', () => {
  assert.deepEqual(suggestMetadata('оскар - Дизайн-ход Hide & Color (сложность сложный, теги моушн звук цвет, тип ремонт).mp4'), {
    title: 'Дизайн-ход Hide & Color', author: 'Оскар', categories: ['ремонт'], tags: ['моушн', 'звук', 'цвет'], difficulty: 'сложный',
  });
  assert.deepEqual(suggestMetadata('Новая работа.webm'), { title: 'Новая работа', author: '', categories: [], tags: [] });
  assert.deepEqual(suggestMetadata('точки рилс 10.mp4'), { title: 'Рилс 10', author: 'Точки', categories: [], tags: [] });
});

test('topic hints and explicit SFX are editable suggestions', () => {
  assert.deepEqual(suggestMetadata('балет - готово.mp4'), { title: 'Балет', author: '', categories: ['танцы'], tags: [] });
  assert.deepEqual(suggestMetadata('самолеты SFX.mov'), { title: 'Самолеты SFX', author: '', categories: [], tags: ['звук'] });
  assert.deepEqual(suggestMetadata('пилатес.mp4').categories, ['фитнес']);
});
