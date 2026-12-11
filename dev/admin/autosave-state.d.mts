type PortfolioShape = {
  revision: number;
  options: { authors: string[]; categories: string[]; tags: string[] };
  reels: Array<{ id: string }>;
};
export function mergeSavedPortfolio<T extends PortfolioShape>(sent: T, current: T, saved: T): T;
export function reconcileCatalog<T extends PortfolioShape>(base: T, current: T, server: T): {
  canRebase: boolean; base: T; draft: T;
};
