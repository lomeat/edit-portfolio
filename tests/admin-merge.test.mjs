import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeThreeWay } from '../dev/admin/autosave-state.mjs';

const reel = (id, fields = {}) => ({
  id, src: `/videos/web/${id}.mp4`, title: id, author: 'Роки',
  categories: [], tags: [], difficulty: 'средний', descriptionMarkdown: '**Описание**', ...fields,
});
const portfolio = (reels = [reel('a'), reel('b')]) => ({
  revision: 1,
  options: { authors: ['Роки'], categories: ['эксперт'], tags: ['звук'] },
  reels,
});
function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

test('bulk server tags and newer local titles merge per field without mutating frozen inputs', () => {
  const base = portfolio();
  const local = structuredClone(base);
  local.reels[0].title = 'Моё новое название';
  local.reels[1].author = 'Другой автор';
  const server = structuredClone(base);
  server.revision = 8;
  server.reels.forEach(row => { row.categories = ['эксперт']; row.tags = ['звук']; row.difficulty = 'сложный'; });
  const before = structuredClone({ base, local, server });
  const result = mergeThreeWay(freeze(base), freeze(local), freeze(server));
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.draft.revision, 8);
  assert.equal(result.draft.reels[0].title, 'Моё новое название');
  assert.equal(result.draft.reels[1].author, 'Другой автор');
  assert.deepEqual(result.draft.reels[0].tags, ['звук']);
  assert.equal(result.draft.reels[1].difficulty, 'сложный');
  assert.deepEqual({ base, local, server }, before);
});

test('identical edits on both sides do not create conflicts', () => {
  const base = portfolio();
  const local = structuredClone(base);
  local.reels[0].title = 'Одинаково';
  local.reels[0].tags = ['звук'];
  const server = structuredClone(local);
  server.revision++;
  assert.deepEqual(mergeThreeWay(base, local, server), { draft: server, conflicts: [] });
});

test('a real same-field conflict keeps the local value pending an explicit decision', () => {
  const base = portfolio();
  const local = structuredClone(base);
  local.reels[0].title = 'Моё';
  const server = structuredClone(base);
  server.reels[0].title = 'Сохранённое';
  const result = mergeThreeWay(base, local, server);
  assert.equal(result.draft.reels[0].title, 'Моё');
  assert.deepEqual(result.conflicts, [{ reelId: 'a', field: 'title', local: 'Моё', server: 'Сохранённое' }]);
});

test('deleted originals never return and server identifiers, paths and other fields stay authoritative', () => {
  const base = portfolio();
  const local = structuredClone(base);
  local.reels[0].title = 'Изменено';
  local.reels[0].src = '/illegal.mp4';
  local.reels[0].extra = 'local';
  const server = portfolio([reel('a', { extra: 'server' }), reel('c')]);
  const result = mergeThreeWay(base, local, server);
  assert.deepEqual(result.draft.reels.map(row => row.id), ['a', 'c']);
  assert.equal(result.draft.reels[0].title, 'Изменено');
  assert.equal(result.draft.reels[0].src, '/videos/web/a.mp4');
  assert.equal(result.draft.reels[0].extra, 'server');
  assert.equal(result.draft.reels[0].descriptionMarkdown, '**Описание**');
  assert.deepEqual(result.conflicts, []);
});

test('dictionary deletion versus rename and incompatible tag arrays remain atomic conflicts', () => {
  const base = portfolio([reel('a', { tags: ['цвет'] })]);
  base.options.tags = ['цвет'];
  const local = structuredClone(base);
  local.options.tags = [];
  local.reels[0].tags = [];
  const server = structuredClone(base);
  server.options.tags = ['цветокор'];
  server.reels[0].tags = ['цветокор'];
  const result = mergeThreeWay(base, local, server);
  assert.deepEqual(result.conflicts, [
    { reelId: 'a', field: 'tags', local: [], server: ['цветокор'] },
    { reelId: null, field: 'tags', local: [], server: ['цветокор'] },
  ]);
  assert.deepEqual(result.draft.options.tags, []);
  assert.deepEqual(result.draft.reels[0].tags, []);
});

test('divergent edits to the same newly discovered row require a choice', () => {
  const base = portfolio([]);
  const local = portfolio([reel('new', { title: 'Локальное название' })]);
  const server = portfolio([reel('new', { title: 'Название сервера' })]);
  const result = mergeThreeWay(base, local, server);
  assert.deepEqual(result.conflicts, [{ reelId: 'new', field: 'title', local: 'Локальное название', server: 'Название сервера' }]);
});
