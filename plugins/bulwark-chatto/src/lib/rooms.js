// The menu's rows from the library's room list (plain values in, plain values out).
import { tr } from './i18n.js';
export const DM = 2;                                      // RoomKind.DM
const PRESENCE = { 1: 'online', 2: 'away', 3: 'busy', 4: 'offline' };
export const presenceName = (status) => PRESENCE[status];

const firstName = (name) => String(name).trim().split(/\s+/)[0];

/** A direct message's other people, and the name it goes by. */
export function direct(room, viewerId) {
  const others = (room.members ?? []).filter((m) => m.id !== viewerId);
  const people = others.length ? others : (room.members ?? []);
  if (!others.length) return { people, name: tr('Notes to self') };
  const name = others.length === 1 ? others[0].displayName || others[0].login
    : others.map((m) => firstName(m.displayName || m.login)).join(', ');
  return { people, name };
}

/**
 * { groups: [{ id, name, rows, entries }], direct: [rows], hidden: [rows] } for the
 * rooms the person is in: rooms by group in the server's order (`entries`: the same rows
 * with the group's links among them), then those in no group; direct
 * messages, newest first; and the ones nobody has written in yet, which aren't listed.
 * `unread(roomId)` says whether a room has unread messages, `counts` how many
 * notifications are unread, `important` how many of those ask for attention. `query`
 * keeps the rows whose name holds it.
 */
export function sidebar({ rooms = [], groups = [], viewerId = null, unread = () => false, counts = {}, important = {}, query = '' }) {
  const wanted = query.trim().toLocaleLowerCase();
  const matches = (row) => row.name.toLocaleLowerCase().includes(wanted);
  const row = (room) => {
    const total = counts[room.id] ?? 0;
    const asking = Math.min(important[room.id] ?? 0, total);
    const base = { id: room.id, unread: !!unread(room.id) || total > 0, important: asking, others: total - asking };
    // Invited, not yet in: it opens on the invitation.
    if (!room.viewerIsMember) return { ...base, kind: 'room', name: room.name, description: room.description ?? '', members: [], invited: true };
    if (room.type !== DM) return { ...base, kind: 'room', name: room.name, description: room.description ?? '', members: [], leave: !room.isUniversal };
    const { people, name } = direct(room, viewerId);
    return { ...base, kind: 'dm', name, description: '', members: people };
  };
  const mine = rooms.filter((r) => r.viewerIsMember || (r.viewerInvitation && r.type !== DM));
  const channels = new Map(mine.filter((r) => r.type !== DM).map((r) => [r.id, r]));
  const placed = new Set();
  const out = groups.map((g) => {
    const entries = (g.items ?? g.roomIds.map((roomId) => ({ type: 'room', roomId }))).flatMap((item) => {
      if (item.type === 'link') return [{ id: item.link.id, kind: 'link', name: item.link.label, url: item.link.url }];
      if (!channels.has(item.roomId) || placed.has(item.roomId)) return [];
      placed.add(item.roomId);
      return [row(channels.get(item.roomId))];
    }).filter(matches);
    return { id: g.id, name: g.name, rows: entries.filter((e) => e.kind !== 'link'), entries };
  });
  const loose = [...channels.values()].filter((r) => !placed.has(r.id)).sort((a, b) => a.name.localeCompare(b.name)).map(row).filter(matches);
  if (loose.length) out.push({ id: 'other', name: tr('Rooms'), rows: loose, entries: loose });
  const dms = mine.filter((r) => r.type === DM)
    .sort((a, b) => String(b.lastMessageAt ?? '').localeCompare(String(a.lastMessageAt ?? '')) || a.id.localeCompare(b.id));
  return { groups: out.filter((g) => g.entries.length), direct: dms.filter((r) => r.hasMessageHistory !== false).map(row).filter(matches),
    hidden: dms.filter((r) => r.hasMessageHistory === false).map(row) };
}

/** Every conversation of the person's, listed or not. */
export const allRows = (side) => [...side.groups.flatMap((g) => g.rows), ...side.direct, ...(side.hidden ?? [])];

/** The rooms to browse: those joined or open to join, by name, holding `query`. */
export function matching(rooms, query = '') {
  const wanted = query.trim().replace(/^#/, '').toLocaleLowerCase();
  return rooms.filter((r) => r.type !== DM && (r.viewerIsMember || r.viewerCanJoinRoom)
    && `${r.name} ${r.description ?? ''}`.toLocaleLowerCase().includes(wanted)).sort((a, b) => a.name.localeCompare(b.name));
}
