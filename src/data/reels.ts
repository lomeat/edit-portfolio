import portfolio from './portfolio.json';
import manifest from '../../public/videos/web/manifest.json';
import type { Reel } from '../types/reel';

const prepared = new Set(manifest.videos.map(video => video.id));

export const reels: readonly Reel[] = portfolio.reels
  .filter(reel => prepared.has(reel.id))
  .map(reel => ({
    ...reel,
    difficulty: ['простой', 'средний', 'сложный'].includes(reel.difficulty ?? '')
      ? reel.difficulty as Reel['difficulty']
      : undefined,
    categories: [reel.author, ...reel.categories]
      .filter(Boolean)
      .filter((category, index, categories) => categories.findIndex(value =>
        value.toLocaleLowerCase('ru') === category.toLocaleLowerCase('ru')) === index),
  }));
