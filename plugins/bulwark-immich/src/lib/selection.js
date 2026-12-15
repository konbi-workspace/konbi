// Selecting photos in a grid: click toggles, shift-click selects the range from the
// last click (in the grid's order).

export function toggle(selected, id) {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

export function selectRange(selected, order, from, to) {
  const a = order.indexOf(from); const b = order.indexOf(to);
  if (a < 0 || b < 0) return toggle(selected, to);
  const next = new Set(selected);
  for (let i = Math.min(a, b); i <= Math.max(a, b); i++) next.add(order[i]);
  return next;
}
