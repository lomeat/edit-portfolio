export function removeAuthor<T extends {
  options: { authors: string[] };
  reels: Array<{ author?: string }>;
}>(portfolio: T, author: string): {
  portfolio: T;
  replacement: string | null;
  affected: number;
};
