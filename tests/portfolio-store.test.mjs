import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createPortfolioStore } from '../scripts/portfolio-store.mjs';

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'portfolio-store-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const filename = path.join(root, 'src/data/portfolio.json');
  const portfolio = {
    revision: 1,
    options: { authors: ['Оскар'], categories: ['ремонт'], tags: ['цвет'] },
    reels: [{
      id: 'one', src: '/videos/web/one.mp4', title: 'Пример', author: 'Оскар',
      categories: ['ремонт'], tags: ['цвет'], descriptionMarkdown: '**Исходное описание**',
    }],
  };
  await mkdir(path.dirname(filename), { recursive: true });
  await writeFile(filename, JSON.stringify(portfolio));
  return {
    root, filename, portfolio,
    sources: [{ id: 'one', source: 'original.mp4', output: 'one.mp4' }],
    store: createPortfolioStore(root),
  };
}

test('metadata and newly added vocabulary persist while stored Markdown survives an editor save', async t => {
  const { root, filename, store, portfolio, sources } = await fixture(t);
  portfolio.options.authors.push('Вероника');
  portfolio.options.categories.push('интервью');
  portfolio.options.tags.push('трекинг', 'переходы');
  const input = {
    revision: portfolio.revision,
    options: portfolio.options,
    reels: [{
      id: 'one', title: 'Новое название', author: 'Вероника',
      categories: ['интервью'], tags: ['трекинг'], difficulty: 'сложный',
    }],
  };
  await store.save(input, sources);
  const persisted = JSON.parse(await readFile(filename, 'utf8'));
  const restarted = await createPortfolioStore(root).read(sources);
  assert.deepEqual(restarted, persisted);
  assert.equal(persisted.revision, 2);
  assert.deepEqual(persisted.options, portfolio.options);
  assert.deepEqual(persisted.reels[0], {
    ...portfolio.reels[0], title: 'Новое название', author: 'Вероника',
    categories: ['интервью'], tags: ['трекинг'], difficulty: 'сложный',
  });
});

test('concurrent saves cannot silently overwrite a newer revision', async t => {
  const { store, portfolio, sources, filename } = await fixture(t);
  const first = structuredClone(portfolio);
  first.reels[0].title = 'Первый вариант';
  const second = structuredClone(portfolio);
  second.reels[0].title = 'Второй вариант';
  const results = await Promise.allSettled([store.save(first, sources), store.save(second, sources)]);
  const success = results.filter(result => result.status === 'fulfilled');
  const failure = results.filter(result => result.status === 'rejected');
  assert.equal(success.length, 1);
  assert.equal(failure.length, 1);
  assert.equal(failure[0].reason.status, 409);
  const persisted = JSON.parse(await readFile(filename, 'utf8'));
  assert.equal(persisted.revision, 2);
  assert.equal(persisted.reels[0].title, success[0].value.reels[0].title);
});

test('editing metadata cannot replace a video source', async t => {
  const { store, portfolio, sources, filename } = await fixture(t);
  const before = await readFile(filename, 'utf8');
  portfolio.reels[0].src = '/videos/web/replacement.mp4';
  await assert.rejects(store.save(portfolio, sources), error => error.status === 400);
  assert.equal(await readFile(filename, 'utf8'), before);
});

test('new cards retain server date and pin across saves and rediscovery', async t => {
  const { store, sources } = await fixture(t);
  const added = [...sources, { id: 'two', source: 'two.mp4', output: 'two.mp4' }];
  const state = await store.read(added);
  const date = state.reels[1].addedAt;
  assert.ok(Number.isFinite(Date.parse(date)));
  state.reels[1].pinned = true;
  state.reels[1].addedAt = 'fake';
  await store.save(state, added);
  const saved = await store.read(added);
  assert.equal(saved.reels[1].addedAt, date);
  assert.equal(saved.reels[1].pinned, true);
  saved.reels[1].pinned = 'false';
  await assert.rejects(store.save(saved, added), error => error.status === 400);
  saved.reels[1].pinned = false;
  assert.equal((await store.save(saved, added)).reels[1].pinned, false);
});
