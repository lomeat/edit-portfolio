export function orderReels<T extends { id: string }>(reels: readonly T[], random?: () => number): T[];
