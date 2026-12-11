export function removeAuthor<T extends {
  options: { authors: string[] };
  reels: Array<{ author?: string }>;
}>(portfolio: T, author: string): {
  portfolio: T;
  replacement: string | null;
  affected: number;
};

type VocabularyPortfolio = {
  options: { categories: string[]; tags: string[] };
  reels: Array<{ categories: string[]; tags: string[] }>;
};
export function renameVocabulary<T extends VocabularyPortfolio>(portfolio: T, kind: 'categories' | 'tags', from: string, to: string): T;
export function removeVocabulary<T extends VocabularyPortfolio>(portfolio: T, kind: 'categories' | 'tags', value: string): T;
