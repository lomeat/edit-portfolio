import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSavedPortfolio, reconcileCatalog } from '../dev/admin/autosave-state.mjs';
const reel = (id, title = id) => ({ id, title, author: 'Оскар', tags: [], categories: [] });
const portfolio = (rows = [reel('a'), reel('b')]) => ({ revision: 1, options: { authors: ['Оскар'], tags: [], categories: [] }, reels: rows });

test('an accepted older save preserves newer edits and uses the new revision', () => {
  const sent = portfolio();
  const current = structuredClone(sent);
  current.reels[0].title = 'новое название';
  current.reels[1].tags = ['цвет'];
  current.options.tags = ['цвет'];
  const saved = structuredClone(sent); saved.revision = 2;
  saved.reels[0].author = 'Оскар нормализован';
  const result = mergeSavedPortfolio(sent, current, saved);
  assert.equal(result.revision, 2);
  assert.equal(result.reels[0].title, 'новое название');
  assert.equal(result.reels[0].author, 'Оскар нормализован');
  assert.deepEqual(result.reels[1].tags, ['цвет']);
  assert.deepEqual(result.options.tags, ['цвет']);
  assert.equal(sent.revision, 1);
});

test('directory-only reconciliation drops deleted rows, adds new ones and keeps local edits', () => {
  const base = portfolio(); const current = structuredClone(base);
  current.reels[0].title = 'черновик';
  current.options.authors = [];
  current.reels[0].author = '';
  const server = portfolio([reel('a'), reel('c')]); server.revision = 2;
  server.options.tags = ['новый'];
  const result = reconcileCatalog(base, current, server);
  assert.equal(result.canRebase, true);
  assert.deepEqual(result.draft.reels.map(row => row.id), ['a', 'c']);
  assert.equal(result.draft.reels[0].title, 'черновик');
  assert.equal(result.draft.reels[0].author, '');
  assert.deepEqual(result.draft.options.authors, []);
  assert.deepEqual(result.draft.options.tags, ['новый']);
  assert.equal(result.draft.revision, 2);
});

test('foreign metadata blocks rebase even while deleted originals disappear', () => {
  const base = portfolio(); const current = structuredClone(base); current.reels[0].title = 'локально';
  const server = portfolio([reel('a', 'чужая правка')]); server.revision = 3;
  const result = reconcileCatalog(base, current, server);
  assert.equal(result.canRebase, false);
  assert.equal(result.draft.revision, 1);
  assert.equal(result.draft.reels.length, 1);
  assert.equal(result.draft.reels[0].title, 'локально');
  assert.equal(result.base, base);
});

test('dictionary deletion in another tab cannot be silently merged', () => {
  const base = portfolio(); const server = structuredClone(base); server.options.authors = []; server.revision++;
  assert.equal(reconcileCatalog(base, base, server).canRebase, false);
});
