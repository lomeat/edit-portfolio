export function startWithReel<T extends { id: string }>(reels: readonly T[], href: string): readonly T[];
export function reelHref(href: string, id: string): string;
