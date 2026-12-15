export function startWithReel(reels, href) {
  const id = new URL(href).searchParams.get('id');
  if (!id) return reels;
  const index = reels.findIndex(reel => reel.id === id);
  if (index <= 0) return reels;
  return [...reels.slice(index), ...reels.slice(0, index)];
}

export function reelHref(href, id) {
  const url = new URL(href);
  url.searchParams.set('id', id);
  return url.href;
}
