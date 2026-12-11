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

test('managed path migration rebases a dirty title and tags onto the current revision', () => {
  const base = portfolio([{ ...reel('a'), src: '/videos/web/video-hash.mp4' }]);
  const current = structuredClone(base);
  current.reels[0].title = 'мой черновик';
  current.reels[0].tags = ['новый тег'];
  current.options.tags = ['новый тег'];
  const server = structuredClone(base);
  server.revision = 8;
  server.reels[0].src = '/videos/web/' + encodeURIComponent('Ролик #1%.mp4');
  const result = reconcileCatalog(base, current, server);
  assert.equal(result.canRebase, true);
  assert.equal(result.base, server);
  assert.equal(result.draft.revision, 8);
  assert.equal(result.draft.reels[0].src, server.reels[0].src);
  assert.equal(result.draft.reels[0].title, 'мой черновик');
  assert.deepEqual(result.draft.reels[0].tags, ['новый тег']);
  assert.deepEqual(result.draft.options.tags, ['новый тег']);
  assert.equal(current.reels[0].src, base.reels[0].src);
});

test('managed paths follow directory changes while foreign metadata still blocks rebase', () => {
  const base = portfolio([{ ...reel('a'), src: '/old.mp4' }, reel('b')]);
  const current = structuredClone(base);
  current.reels[0].title = 'локально';
  const server = portfolio([{ ...reel('a'), src: '/new.mp4' }, reel('c')]);
  server.revision = 3;
  const safe = reconcileCatalog(base, current, server);
  assert.equal(safe.canRebase, true);
  assert.equal(safe.draft.reels[0].src, '/new.mp4');
  assert.equal(safe.draft.reels[0].title, 'локально');
  server.reels[0].tags = ['чужой тег'];
  const conflict = reconcileCatalog(base, current, server);
  assert.equal(conflict.canRebase, false);
  assert.equal(conflict.base, base);
  assert.equal(conflict.draft.revision, base.revision);
  assert.equal(conflict.draft.reels[0].src, '/new.mp4');
  assert.deepEqual(conflict.draft.reels[0].tags, []);
  assert.equal(server.reels[0].title, 'a');
});

test('save response always owns managed paths while retaining edits after the sent snapshot', () => {
  const sent = portfolio([{ ...reel('a'), src: '/sent.mp4' }]);
  const current = structuredClone(sent);
  current.reels[0].src = '/stale-cache.mp4';
  current.reels[0].title = 'новое название';
  current.reels[0].tags = ['мой тег'];
  const saved = structuredClone(sent);
  saved.revision = 4;
  saved.reels[0].src = '/videos/web/' + encodeURIComponent('Новое имя.mp4');
  const result = mergeSavedPortfolio(sent, current, saved);
  assert.equal(result.revision, 4);
  assert.equal(result.reels[0].id, saved.reels[0].id);
  assert.equal(result.reels[0].src, saved.reels[0].src);
  assert.equal(result.reels[0].title, 'новое название');
  assert.deepEqual(result.reels[0].tags, ['мой тег']);
  const noSentRow = mergeSavedPortfolio(portfolio([]), current, saved);
  assert.equal(noSentRow.reels[0].src, saved.reels[0].src);
  assert.equal(noSentRow.reels[0].title, 'новое название');
});
