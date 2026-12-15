import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { suggestMetadata } from './discover-videos.mjs';
import { deleteReelFiles, ReelDeletionError } from './delete-reel.mjs';
import { mediaFileStat, webSourceUrl } from './media-files.mjs';

export class AdminError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function text(value, label) {
  if (typeof value !== 'string') throw new AdminError(400, `Некорректное поле «${label}»`);
  return value.trim();
}

function values(value, label) {
  if (!Array.isArray(value)) throw new AdminError(400, `Некорректный список «${label}»`);
  const entries = value.map(item => text(item, label)).filter(Boolean);
  return [...new Map(entries.map(item => [item.toLocaleLowerCase('ru'), item])).values()];
}

function editedReel(input, existing) {
  if (!input || input.id !== existing.id) throw new AdminError(400, 'Неизвестный ролик');
  if (input.src !== undefined && input.src !== existing.src) throw new AdminError(400, 'Путь к видео нельзя изменить');
  const title = text(input.title, 'Название');
  if (!title) throw new AdminError(400, 'Название ролика не может быть пустым');
  if (input.pinned !== undefined && typeof input.pinned !== 'boolean') {
    throw new AdminError(400, 'Некорректное закрепление');
  }
  const difficulty = input.difficulty || undefined;
  if (difficulty && !['сложный', 'средний', 'простой'].includes(difficulty)) {
    throw new AdminError(400, 'Некорректная сложность');
  }
  return {
    ...existing,
    ...(input.pinned !== undefined ? { pinned: input.pinned } : {}),
    title,
    author: text(input.author ?? '', 'Автор'),
    categories: values(input.categories, 'Категории'),
    tags: values(input.tags, 'Теги'),
    difficulty,
  };
}

export function createPortfolioStore(root) {
  const filename = path.join(root, 'src/data/portfolio.json');
  let pending = Promise.resolve();

  function serial(task) {
    const result = pending.then(task);
    pending = result.catch(() => {});
    return result;
  }

  async function write(portfolio) {
    const temporary = `${filename}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(portfolio, null, 2) + '\n', { flag: 'wx' });
      await rename(temporary, filename);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async function reconcile(sources) {
    const portfolio = JSON.parse(await readFile(filename, 'utf8'));
    const active = new Set(sources.map(source => source.id));
    const retained = portfolio.reels.filter(reel => active.has(reel.id));
    let changed = retained.length !== portfolio.reels.length;
    portfolio.reels = retained;
    const known = new Set(retained.map(reel => reel.id));
    for (const source of sources) {
      if (known.has(source.id)) {
        const reel = retained.find(reel => reel.id === source.id);
        const nextSrc = webSourceUrl(source.output);
        // A planned rename becomes public only once its physical output exists.
        if (reel.src !== nextSrc && await mediaFileStat(root, 'public/videos/web', source.output)) {
          reel.src = nextSrc;
          changed = true;
        }
        continue;
      }
      const suggested = suggestMetadata(source.source);
      portfolio.reels.push({
        ...suggested,
        id: source.id,
        addedAt: new Date().toISOString(),
        src: webSourceUrl(source.output),
        descriptionMarkdown: '',
        author: suggested.author ?? '',
        categories: suggested.categories ?? [],
        tags: suggested.tags ?? [],
      });
      known.add(source.id);
      changed = true;
    }
    if (changed) {
      portfolio.options = enrichOptions(portfolio.options, portfolio.reels);
      portfolio.revision += 1;
      await write(portfolio);
    }
    return portfolio;
  }

  function enrichOptions(options, reels) {
    return {
      authors: values([...options.authors, ...reels.map(reel => reel.author ?? '')], 'Авторы'),
      categories: values([...options.categories, ...reels.flatMap(reel => reel.categories ?? [])], 'Категории'),
      tags: values([...options.tags, ...reels.flatMap(reel => reel.tags ?? [])], 'Теги'),
    };
  }

  return {
    read(sources) {
      return serial(() => reconcile(sources));
    },
    remove(id, input, sources, deletionOptions) {
      return serial(async () => {
        if (input?.confirm !== true) throw new AdminError(400, 'Подтвердите удаление ролика');
        if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new AdminError(400, 'Некорректный ID ролика');
        const existing = await reconcile(sources);
        if (input.revision !== existing.revision) throw new AdminError(409, 'Данные изменились. Обновите каталог перед удалением.');
        if (!existing.reels.some(reel => reel.id === id)) throw new AdminError(404, 'Ролик уже удалён или не найден');
        const portfolio = { ...existing, revision: existing.revision + 1, reels: existing.reels.filter(reel => reel.id !== id) };
        try {
          const retained = await deleteReelFiles(root, id, portfolio, write, deletionOptions);
          return { portfolio, sources: retained };
        } catch (error) {
          if (error instanceof ReelDeletionError) throw new AdminError(error.status, error.message);
          throw error;
        }
      });
    },
    save(input, sources) {
      return serial(async () => {
        const existing = await reconcile(sources);
        if (input?.revision !== existing.revision) {
          throw new AdminError(409, 'Данные уже изменены в другой вкладке. Обновите список перед сохранением.');
        }
        if (!Array.isArray(input.reels) || input.reels.length !== existing.reels.length) {
          throw new AdminError(400, 'Список роликов изменился. Обновите панель.');
        }
        const byId = new Map(input.reels.map(reel => [reel?.id, reel]));
        if (byId.size !== existing.reels.length || existing.reels.some(reel => !byId.has(reel.id))) {
          throw new AdminError(400, 'Некорректный список роликов');
        }
        const options = {
          authors: values(input.options?.authors, 'Авторы'),
          categories: values(input.options?.categories, 'Категории'),
          tags: values(input.options?.tags, 'Теги'),
        };
        const reels = existing.reels.map(reel => editedReel(byId.get(reel.id), reel));
        const portfolio = { ...existing, revision: existing.revision + 1, options: enrichOptions(options, reels), reels };
        await write(portfolio);
        return portfolio;
      });
    },
  };
}
