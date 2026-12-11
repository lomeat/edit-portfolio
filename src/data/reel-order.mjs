const pinnedIds = ['design-move', 'video-5e81411bf470', 'video-d1c6570e8a2f'];

/** Keep the opening works fixed and shuffle the rest without mutating the catalogue. */
export function orderReels(reels, random = Math.random) {
  const byId = new Map(reels.map(reel => [reel.id, reel]));
  const pinned = pinnedIds.map(id => byId.get(id)).filter(Boolean);
  const pinnedSet = new Set(pinnedIds);
  const tail = reels.filter(reel => !pinnedSet.has(reel.id));
  for (let index = tail.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [tail[index], tail[other]] = [tail[other], tail[index]];
  }
  return [...pinned, ...tail];
}
