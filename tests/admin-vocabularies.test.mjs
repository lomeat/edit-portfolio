import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { renameVocabulary, removeVocabulary } from '../dev/admin/metadata-editing.mjs';
import { createPortfolioStore } from '../scripts/portfolio-store.mjs';

function portfolio() {
  return {
    revision: 1,
    options: { authors: ['Оскар'], categories: ['ремонт', 'стройка'], tags: ['цвет', 'звук', 'моушн'] },
    reels: [
      { id: 'one', src: '/videos/web/one.mp4', title: 'Один', author: 'Оскар', difficulty: 'сложный', categories: ['РЕМОНТ', 'стройка'], tags: ['цвет', 'звук'], descriptionMarkdown: '**Описание**' },
      { id: 'two', src: '/videos/web/two.mp4', title: 'Два', author: 'Оскар', difficulty: 'простой', categories: ['ремонт'], tags: ['ЗВУК', 'моушн'], descriptionMarkdown: '' },
    ],
  };
}
function freeze(value) {
  if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze); }
  return value;
}

test('renaming a shared tag merges an existing target in every work without changing input or other fields', () => {
  const original = freeze(portfolio());
  const result = renameVocabulary(original, 'tags', ' ЗВУК ', ' ЦВЕТ ');
  assert.deepEqual(result.options.tags, ['цвет', 'моушн']);
  assert.deepEqual(result.reels.map(reel => reel.tags), [['цвет'], ['цвет', 'моушн']]);
  for (let index = 0; index < result.reels.length; index++) {
    const { tags, ...other } = result.reels[index];
    const { tags: oldTags, ...oldOther } = original.reels[index];
    assert.deepEqual(other, oldOther);
  }
  assert.deepEqual(original.options.tags, ['цвет', 'звук', 'моушн']);
});

test('removing a type clears only that type from all works and keeps authors and difficulty', () => {
  const original = freeze(portfolio());
  const result = removeVocabulary(original, 'categories', ' Ремонт ');
  assert.deepEqual(result.options.categories, ['стройка']);
  assert.deepEqual(result.reels.map(reel => reel.categories), [['стройка'], []]);
  assert.equal(result.reels[0].author, 'Оскар');
  assert.equal(result.reels[0].difficulty, 'сложный');
  assert.deepEqual(result.reels[0].tags, original.reels[0].tags);
  assert.deepEqual(original.reels[0].categories, ['РЕМОНТ', 'стройка']);
});

test('edited labels normalize Unicode and whitespace while empty names and invalid dictionaries are rejected', () => {
  const original = portfolio();
  const result = renameVocabulary(original, 'categories', 'стройка', '  Дизайн  ');
  assert.deepEqual(result.options.categories, ['ремонт', 'дизайн']);
  assert.deepEqual(result.reels[0].categories, ['РЕМОНТ', 'дизайн']);
  assert.throws(() => renameVocabulary(original, 'tags', 'цвет', '  '));
  assert.throws(() => removeVocabulary(original, 'authors', 'Оскар'));
});

test('shared deletion and renaming remain persisted after a store save and reopen', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'admin-vocabulary-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'src/data'), { recursive: true });
  const original = portfolio();
  await writeFile(path.join(root, 'src/data/portfolio.json'), JSON.stringify(original));
  const sources = original.reels.map(reel => ({ id: reel.id, source: `${reel.id}.mp4`, output: `${reel.id}.mp4` }));
  const edited = renameVocabulary(removeVocabulary(original, 'categories', 'ремонт'), 'tags', 'звук', 'цвет');
  const saved = await createPortfolioStore(root).save(edited, sources);
  const reopened = await createPortfolioStore(root).read(sources);
  assert.deepEqual(reopened, saved);
  assert.deepEqual(reopened.options.categories, ['стройка']);
  assert.deepEqual(reopened.options.tags, ['цвет', 'моушн']);
  assert.deepEqual(reopened.reels.map(reel => reel.tags), [['цвет'], ['цвет', 'моушн']]);
  assert.equal(reopened.reels[0].descriptionMarkdown, '**Описание**');
});
