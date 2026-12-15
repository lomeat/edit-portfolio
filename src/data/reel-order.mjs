const week = 7 * 24 * 60 * 60 * 1000;

function shuffle(items, random) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
}

export function orderReels(reels, random = Math.random, now = Date.now()) {
  const pinned = [];
  const recent = [];
  const older = [];
  for (const reel of reels) {
    if (reel.pinned) pinned.push(reel);
    else if (Date.parse(reel.addedAt) >= now - week) recent.push(reel);
    else older.push(reel);
  }
  shuffle(pinned, random);
  shuffle(older, random);
  // Later catalogue entries win when several files were discovered together.
  recent.reverse().sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt));
  return [...pinned, ...recent, ...older];
}
