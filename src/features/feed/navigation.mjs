export function wrap(index, count) {
  return count > 0 ? ((index % count) + count) % count : 0;
}

export function slotRole(slot, centerSlot) {
  const role = wrap(slot - centerSlot, 3);
  return role === 2 ? -1 : role;
}

export function advance(index, centerSlot, direction, count) {
  return {
    index: wrap(index + direction, count),
    centerSlot: wrap(centerSlot + direction, 3),
  };
}
