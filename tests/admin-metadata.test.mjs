import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { removeAuthor } from '../dev/admin/metadata-editing.mjs';
import { createPortfolioStore } from '../scripts/portfolio-store.mjs';

function portfolio(authors, author = authors[0]) {
  return {
    revision: 3,
    options: { authors, categories: ['ремонт'], tags: ['цвет'] },
    reels: [
      { id: 'one', src: '/videos/web/one.mp4', title: 'Работа', author, categories: ['ремонт'], tags: ['цвет'], difficulty: 'сложный', descriptionMarkdown: '**Описание**' },
      { id: 'two', src: '/videos/web/two.mp4', title: 'Другая работа', author: 'Другой', categories: [], tags: [], descriptionMarkdown: '' },
    ],
  };
}

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

test('removing an author without a plausible replacement clears only their works without mutation', () => {
  const original = deepFreeze(portfolio(['Оскар', 'Другой']));
  const result = removeAuthor(original, 'Оскар');
  assert.equal(result.replacement, null);
  assert.equal(result.affected, 1);
  assert.deepEqual(result.portfolio.options.authors, ['Другой']);
  assert.deepEqual(result.portfolio.reels[0], { ...original.reels[0], author: '' });
  assert.strictEqual(result.portfolio.reels[1], original.reels[1]);
  assert.equal(original.reels[0].author, 'Оскар');
  assert.equal(result.portfolio.revision, original.revision);
});

test('a unique spelling normalized for case, spaces, punctuation and ё is reused', () => {
  const result = removeAuthor(portfolio(['Артём студия', 'АРТЕМ-СТУДИЯ', 'Другой'], 'артём студия'), 'Артём студия');
  assert.equal(result.replacement, 'АРТЕМ-СТУДИЯ');
  assert.equal(result.portfolio.reels[0].author, 'АРТЕМ-СТУДИЯ');
});

test('a unique sufficiently close typo is reused while unrelated or short names are not', () => {
  assert.equal(removeAuthor(portfolio(['Оскар', 'Оскара', 'Другой']), 'Оскар').replacement, 'Оскара');
  assert.equal(removeAuthor(portfolio(['Александра', 'Александро']), 'Александра').replacement, 'Александро');
  assert.equal(removeAuthor(portfolio(['Ян', 'Ан']), 'Ян').replacement, null);
  assert.equal(removeAuthor(portfolio(['Анна', 'Инна']), 'Анна').replacement, null);
  assert.equal(removeAuthor(portfolio(['Оскар', 'Павел']), 'Оскар').replacement, null);
});

test('multiple normalized or close candidates leave an explicit missing author', () => {
  assert.equal(removeAuthor(portfolio(['Оскар', 'Оскар!', 'Оскар.']), 'Оскар').replacement, null);
  const result = removeAuthor(portfolio(['Оскар', 'Оскара', 'Оскарс']), 'Оскар');
  assert.equal(result.replacement, null);
  assert.equal(result.portfolio.reels[0].author, '');
});

test('empty vocabularies and already missing authors remain safe', () => {
  const original = portfolio([], undefined);
  delete original.reels[0].author;
  const result = removeAuthor(original, '');
  assert.equal(result.affected, 0);
  assert.equal(result.replacement, null);
  assert.deepEqual(result.portfolio, original);
});

test('saving deletion does not resurrect the author or lose other persisted fields', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'admin-author-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const original = portfolio(['Оскар', 'Другой']);
  const filename = path.join(root, 'src/data/portfolio.json');
  await mkdir(path.dirname(filename), { recursive: true });
  await writeFile(filename, JSON.stringify(original));
  const sources = original.reels.map(reel => ({ id: reel.id, source: reel.id + '.mp4', output: reel.id + '.mp4' }));
  await createPortfolioStore(root).save(removeAuthor(original, 'Оскар').portfolio, sources);
  const saved = await createPortfolioStore(root).read(sources);
  assert.deepEqual(saved.options.authors, ['Другой']);
  assert.equal(saved.reels[0].author, '');
  assert.equal(saved.reels[0].descriptionMarkdown, '**Описание**');
  assert.deepEqual(saved.reels[0].categories, ['ремонт']);
  assert.deepEqual(saved.reels[0].tags, ['цвет']);

  const withReplacement = portfolio(['Оскар жк', 'Оскар', 'Другой']);
  await writeFile(filename, JSON.stringify(withReplacement));
  await createPortfolioStore(root).save(removeAuthor(withReplacement, 'Оскар жк').portfolio, sources);
  const remapped = await createPortfolioStore(root).read(sources);
  assert.deepEqual(remapped.options.authors, ['Оскар', 'Другой']);
  assert.equal(remapped.reels[0].author, 'Оскар');
});

test('real author aliases prefer transliteration and the unqualified base without reversing it', () => {
  const names = ['Оскар', 'Вероника', 'Точки', 'оскар жк', 'оскар стройка', 'оскар юмор', 'поюров', 'роберт', 'veronika'];
  assert.equal(removeAuthor(portfolio(names, 'veronika'), 'veronika').replacement, 'Вероника');
  assert.equal(removeAuthor(portfolio(names, 'Вероника'), 'Вероника').replacement, 'veronika');
  for (const author of ['оскар жк', 'оскар стройка', 'оскар юмор']) {
    const result = removeAuthor(portfolio(names, author), author);
    assert.equal(result.replacement, 'Оскар');
    assert.equal(result.portfolio.reels[0].author, 'Оскар');
  }
  assert.equal(removeAuthor(portfolio(names), 'Оскар').replacement, null);
  assert.equal(removeAuthor(portfolio(names, 'поюров'), 'поюров').replacement, null);
});
