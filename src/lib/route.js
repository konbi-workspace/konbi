// The addresses below /apps/chat (SPEC 7): r/<room>, dm/<person>, each also with
// t/<message> for an open thread; browse (rooms) and new (a direct message).
export function parsePath(path = '') {
  const [kind, id, part, thread] = String(path).replace(/^\/+/, '').split('/');
  if (kind === 'design' || kind === 'proof') return { page: kind };
  if (kind === 'browse' || kind === 'new') return { page: 'chat', view: kind };
  if ((kind === 'r' || kind === 'dm') && id) {
    return { page: 'chat', kind, id: decodeURIComponent(id), ...(part === 't' && thread ? { thread: decodeURIComponent(thread) } : {}) };
  }
  return { page: 'chat' };
}

/** A row's address: a conversation with one other person goes by that person. */
export function pathFor(row, thread) {
  const base = row.kind === 'dm' && row.members.length === 1 ? `dm/${row.members[0].id}` : `r/${row.id}`;
  return thread ? `${base}/t/${thread}` : base;
}

/** The row an address names, or undefined. */
export function rowFor(route, rows) {
  if (route.kind === 'r') return rows.find((r) => r.id === route.id);
  if (route.kind === 'dm') return rows.find((r) => r.kind === 'dm' && r.members.length === 1 && r.members[0].id === route.id);
  return undefined;
}
