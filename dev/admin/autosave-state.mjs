function signature(value) {
  return JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
}
const same = (left, right) => signature(left) === signature(right);

// A delayed response may normalize the snapshot, but must never replace edits
// made since that snapshot was sent.
export function mergeSavedPortfolio(sent, current, saved) {
  const sentRows = new Map(sent.reels.map(reel => [reel.id, reel]));
  const currentRows = new Map(current.reels.map(reel => [reel.id, reel]));
  const reels = saved.reels.map(row => {
    const before = sentRows.get(row.id);
    const now = currentRows.get(row.id);
    if (!before || !now) return now ?? row;
    return Object.fromEntries([...new Set([...Object.keys(row), ...Object.keys(now)])].map(key =>
      [key, same(before[key], now[key]) ? row[key] : now[key]]));
  });
  return {
    ...current,
    revision: saved.revision,
    options: Object.fromEntries(Object.keys(saved.options).map(key => [key,
      same(sent.options[key], current.options[key]) ? saved.options[key] : current.options[key]])),
    reels,
  };
}

// Auto-rebase is limited to filesystem changes. A real metadata change in
// another tab remains a conflict; removed files still disappear immediately.
export function reconcileCatalog(base, current, server) {
  const baseRows = new Map(base.reels.map(reel => [reel.id, reel]));
  const currentRows = new Map(current.reels.map(reel => [reel.id, reel]));
  const serverRows = new Map(server.reels.map(reel => [reel.id, reel]));
  const changedIds = base.reels.length !== server.reels.length || base.reels.some(reel => !serverRows.has(reel.id));
  const survivingUnchanged = server.reels.every(reel => !baseRows.has(reel.id) || same(baseRows.get(reel.id), reel));
  const optionsOnlyAdded = Object.keys(base.options).every(key => base.options[key].every(value => server.options[key].includes(value)));
  const sameMetadata = same(base.options, server.options) && same(base.reels, server.reels);
  const canRebase = sameMetadata || (changedIds && survivingUnchanged && optionsOnlyAdded);
  const options = Object.fromEntries(Object.keys(current.options).map(key => [key, [
    ...current.options[key],
    ...server.options[key].filter(value => !base.options[key].includes(value) && !current.options[key].includes(value)),
  ]]));
  const draft = {
    ...current,
    revision: canRebase ? server.revision : current.revision,
    options,
    reels: server.reels.map(reel => currentRows.get(reel.id) ?? reel),
  };
  return { canRebase, base: canRebase ? server : base, draft };
}
