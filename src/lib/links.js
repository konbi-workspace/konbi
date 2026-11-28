// Links to places in Chat, as Chatto writes them (SPEC 6.5): which one an address is.
const ROOM = /^(R[a-zA-Z0-9]{14}|[a-f0-9]{14})$/;
const EVENT = /^E[a-zA-Z0-9]{14}$/;
const ID = /^[\w-]{1,64}$/;

/**
 * `web` is Chat's public address. Returns null for anything else, or one of
 * { kind: 'server' }, { kind: 'room', roomId }, { kind: 'user', userId },
 * { kind: 'message', roomId | userId, messageId, threadId? }.
 */
export function chatLink(address, web) {
  if (!web) return null;
  let url;
  let home;
  try {
    home = new URL(web);
    if (!/^(https?:\/\/|\/(?!\/))/i.test(address)) return null;
    url = new URL(address, home);
  } catch { return null; }
  if (url.origin !== home.origin || url.username || url.password || url.search || url.hash) return null;
  // Each part by itself: an encoded slash never changes the address's shape.
  let parts;
  try { parts = url.pathname.replace(/\/$/, '').split('/').slice(1).map(decodeURIComponent); } catch { return null; }
  if (!parts.length) return { kind: 'server' };
  if (parts[0] !== 'chat' || parts[1] !== '-') return null;
  let rest = parts.slice(2);
  if (!rest.length) return { kind: 'server' };
  let place;
  if (rest[0] === 'user') {
    if (!ID.test(rest[1] ?? '')) return null;
    place = { userId: rest[1] };
    rest = rest.slice(2);
  } else {
    if (!ROOM.test(rest[0])) return null;
    place = { roomId: rest[0] };
    rest = rest.slice(1);
  }
  if (!rest.length) return { kind: place.userId ? 'user' : 'room', ...place };
  const threadId = rest.length === 3 ? rest.shift() : undefined;
  if (rest.length !== 2 || rest[0] !== 'm' || !EVENT.test(rest[1]) || (threadId && !EVENT.test(threadId))) return null;
  return { kind: 'message', ...place, messageId: rest[1], ...(threadId ? { threadId } : {}) };
}

/** Where a sidebar link leads: a place in the app, or an address to open. `web` is Chat's
 * public address, which a path starts from. Null when it can't be told. */
export function sidebarTarget(url, web) {
  const place = chatLink(url, web);
  if (place?.roomId) {
    const thread = place.threadId ? `/t/${place.threadId}` : '';
    return { app: `r/${place.roomId}${thread}${place.messageId ? `/m/${place.messageId}` : ''}` };
  }
  try {
    const to = new URL(url, web || undefined);
    return ['http:', 'https:'].includes(to.protocol) ? { external: to.href } : null;
  } catch { return null; }
}
