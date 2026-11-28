// "Next unread" (Chatto's feature record 012): important notifications first, then the
// others, then rooms with only an unread mark; among equals, the menu's order. It uses
// what is already loaded.
import { important, targetPath } from './notify.js';

/** `rows`: every conversation in the menu's order. Null when nothing is left. */
export function nextUnread(occurrences, rows, { current = null } = {}) {
  const place = new Map(rows.map((r, i) => [r.id, i]));
  const found = occurrences.filter((o) => o.unread && targetPath(o))
    .map((o) => ({ o, rank: important(o) ? 0 : 1, at: place.get(o.room.id) ?? rows.length, where: `${o.room.id} ${o.threadRootId ?? ''}` }))
    .sort((a, b) => a.rank - b.rank || a.at - b.at || a.where.localeCompare(b.where) || String(b.o.createdAt).localeCompare(String(a.o.createdAt)));
  const first = found[0];
  if (first) {
    const same = found.filter((f) => f.rank === first.rank && f.where === first.where);
    const path = targetPath(first.o);
    return { path, eventId: path.includes('/m/') ? first.o.eventId : null, ids: same.map((f) => f.o.id) };
  }
  const row = rows.find((r) => r.unread && !r.invited && r.id !== current);
  return row ? { path: `r/${encodeURIComponent(row.id)}`, eventId: null, ids: [] } : null;
}
