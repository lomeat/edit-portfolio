export function orderReels<T extends { id: string; pinned?: boolean; addedAt?: string }>(reels: readonly T[], random?: () => number, now?: number): T[];
