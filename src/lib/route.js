// The addresses below /apps/chat (SPEC 7): r/<room>, dm/<person>, each also with
// t/<message> for an open thread and then m/<message> for a message to show; browse
// (rooms) and new (a direct message).
export function parsePath(path = '') {
  const [kind, id, ...rest] = String(path).replace(/^\/+/, '').split('/');
  if (kind === 'design' || kind === 'proof') return { page: kind };
  if (kind === 'browse' || kind === 'new') return { page: 'chat', view: kind };
  if ((kind === 'r' || kind === 'dm') && id) {
    const part = (letter) => (rest[0] === letter && rest[1] ? decodeURIComponent(rest.splice(0, 2)[1]) : undefined);
    const thread = part('t');
    const message = part('m');
    return { page: 'chat', kind, id: decodeURIComponent(id), ...(thread ? { thread } : {}), ...(message ? { message } : {}) };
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
