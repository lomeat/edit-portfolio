function signature(value) {
  return JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
}
const same = (left, right) => signature(left) === signature(right);
const metadata = ({ id, src, addedAt, ...fields }) => fields;
const withServerPaths = (local, server) => ({ ...local, id: server.id, ...('addedAt' in server ? { addedAt: server.addedAt } : {}), ...('src' in server ? { src: server.src } : {}) });

// A delayed response may normalize the snapshot, but must never replace edits
// made since that snapshot was sent.
export function mergeSavedPortfolio(sent, current, saved) {
  const sentRows = new Map(sent.reels.map(reel => [reel.id, reel]));
  const currentRows = new Map(current.reels.map(reel => [reel.id, reel]));
  const reels = saved.reels.map(row => {
    const before = sentRows.get(row.id);
    const now = currentRows.get(row.id);
    if (!before || !now) return now ? withServerPaths(now, row) : row;
    return withServerPaths(Object.fromEntries([...new Set([...Object.keys(row), ...Object.keys(now)])].map(key =>
      [key, same(before[key], now[key]) ? row[key] : now[key]])), row);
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
  const survivingUnchanged = server.reels.every(reel => !baseRows.has(reel.id) || same(metadata(baseRows.get(reel.id)), metadata(reel)));
  const optionsOnlyAdded = Object.keys(base.options).every(key => base.options[key].every(value => server.options[key].includes(value)));
  const sameMetadata = same(base.options, server.options) && same(base.reels.map(reel => ({ id: reel.id, ...metadata(reel) })), server.reels.map(reel => ({ id: reel.id, ...metadata(reel) })));
  const canRebase = sameMetadata || (changedIds && survivingUnchanged && optionsOnlyAdded);
  const options = Object.fromEntries(Object.keys(current.options).map(key => [key, [
    ...current.options[key],
    ...server.options[key].filter(value => !base.options[key].includes(value) && !current.options[key].includes(value)),
  ]]));
  const draft = {
    ...current,
    revision: canRebase ? server.revision : current.revision,
    options,
    reels: server.reels.map(reel => withServerPaths(currentRows.get(reel.id) ?? reel, reel)),
  };
  return { canRebase, base: canRebase ? server : base, draft };
}

const editableReelFields = ['title', 'pinned', 'author', 'categories', 'tags', 'difficulty', 'descriptionMarkdown'];

// Compare each editable field against the common base. Arrays stay atomic:
// combining labels by union could silently undo a deliberate rename/removal.
export function mergeThreeWay(base, local, server) {
  const conflicts = [];
  function mergeField(reelId, field, before, mine, theirs) {
    if (same(mine, before)) return theirs;
    if (same(theirs, before) || same(mine, theirs)) return mine;
    conflicts.push({ reelId, field, local: mine, server: theirs });
    return mine;
  }
  const baseRows = new Map(base.reels.map(reel => [reel.id, reel]));
  const localRows = new Map(local.reels.map(reel => [reel.id, reel]));
  const reels = server.reels.map(theirs => {
    const mine = localRows.get(theirs.id);
    if (!mine) return { ...theirs };
    const before = baseRows.get(theirs.id);
    const merged = { ...theirs };
    for (const field of editableReelFields) {
      if (field in theirs || field in mine || (before && field in before)) {
        merged[field] = mergeField(theirs.id, field, before?.[field], mine[field], theirs[field]);
      }
    }
    return merged;
  });
  const options = { ...server.options };
  for (const field of ['authors', 'categories', 'tags']) {
    options[field] = mergeField(null, field, base.options[field], local.options[field], server.options[field]);
  }
  return { draft: { ...server, revision: server.revision, options, reels }, conflicts };
}
