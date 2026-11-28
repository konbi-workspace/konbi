// The addresses below /apps/chat (SPEC 7): r/<room>, dm/<person>, each also with
// t/<message> for an open thread, then m/<message> for a message to show, then a panel
// beside it: pins, members, who/<person>, notice or invite; browse
// (rooms), new (a direct message), notifications[/unread][/<type>],
// notifications/settings[/group/<id> or /room/<id>], threads[/mine][/unread],
// search[/in/<room>] (what is searched for stays out of the address) and
// settings[/<tab>] (the notifications tab goes by notifications/settings) and
// admin[/rooms[/room/<id>, /group/<id>, /link/<id>, /new-room[/<group>], /new-group,
// /new-link[/<group>]]].
const TYPES = ['reactions', 'replies', 'mentions'];
const PANELS = ['pins', 'members', 'who', 'notice', 'invite'];
export const SETTINGS = ['profile', 'account', 'notifications', 'composer', 'time', 'voice'];

const ADMIN_PANELS = { room: true, group: true, link: true, 'new-room': false, 'new-group': false, 'new-link': false };   // true: names one

/** The administration, or what is edited beside it. */
export const adminPath = (what, id) => ['admin/rooms', what, id ? encodeURIComponent(id) : null].filter(Boolean).join('/');

export const settingsPath = (tab = 'profile') => (tab === 'notifications' ? 'notifications/settings' : `settings/${tab}`);

export const notificationsPath = ({ status = 'all', type = 'all' } = {}) =>
  ['notifications', status === 'unread' ? 'unread' : null, TYPES.includes(type) ? type : null].filter(Boolean).join('/');

export const threadsPath = ({ tab = 'followed', status = 'all' } = {}) =>
  ['threads', tab === 'mine' ? 'mine' : null, status === 'unread' ? 'unread' : null].filter(Boolean).join('/');

export function parsePath(path = '') {
  const [kind, id, ...rest] = String(path).replace(/^\/+/, '').split('/');
  if (kind === 'design' || kind === 'proof') return { page: kind };
  if (kind === 'browse' || kind === 'new') return { page: 'chat', view: kind };
  const words = [id, ...rest];
  if (kind === 'notifications' && id === 'settings') {
    const [what, which] = rest;
    const at = (what === 'room' || what === 'group') && which ? { kind: what === 'room' ? 'room' : 'roomGroup', id: decodeURIComponent(which) } : { kind: 'server' };
    return { page: 'chat', view: 'settings', tab: 'notifications', scope: at };
  }
  if (kind === 'settings') {
    const tab = SETTINGS.includes(id) ? id : 'profile';
    return { page: 'chat', view: 'settings', tab, ...(tab === 'notifications' ? { scope: { kind: 'server' } } : {}) };
  }
  if (kind === 'admin') {
    const [what, which] = rest;
    const named = Object.hasOwn(ADMIN_PANELS, what ?? '') && (which || !ADMIN_PANELS[what]);
    return { page: 'chat', view: kind, section: 'rooms', ...(id === 'rooms' && named ? { edit: { what, id: which ? decodeURIComponent(which) : '' } } : {}) };
  }
  if (kind === 'notifications') {
    return { page: 'chat', view: kind, status: words.includes('unread') ? 'unread' : 'all', type: TYPES.find((t) => words.includes(t)) ?? 'all' };
  }
  if (kind === 'search') return { page: 'chat', view: kind, ...(id === 'in' && rest[0] ? { room: decodeURIComponent(rest[0]) } : {}) };
  if (kind === 'threads') return { page: 'chat', view: kind, tab: words.includes('mine') ? 'mine' : 'followed', status: words.includes('unread') ? 'unread' : 'all' };
  if ((kind === 'r' || kind === 'dm') && id) {
    const part = (letter) => (rest[0] === letter && rest[1] ? decodeURIComponent(rest.splice(0, 2)[1]) : undefined);
    const thread = part('t');
    const message = part('m');
    // A person's profile names the person.
    const panel = PANELS.includes(rest[0]) && (rest[0] !== 'who' || rest[1]) ? rest[0] : undefined;
    const who = panel === 'who' ? decodeURIComponent(rest[1]) : undefined;
    return { page: 'chat', kind, id: decodeURIComponent(id), ...(thread ? { thread } : {}), ...(message ? { message } : {}), ...(panel ? { panel } : {}), ...(who ? { who } : {}) };
  }
  return { page: 'chat' };
}

/** A row's address: a conversation with one other person goes by that person. */
export function pathFor(row, thread) {
  const base = row.kind === 'dm' && row.members.length === 1 ? `dm/${row.members[0].id}` : `r/${row.id}`;
  return thread ? `${base}/t/${thread}` : base;
}

/** A conversation's address with a panel beside it. */
export function panelPath(row, panel, who) {
  return `${pathFor(row)}/${panel}${who ? `/${encodeURIComponent(who)}` : ''}`;
}

/** An address without the message it showed and the panel beside it. */
export const plainPath = (path) => String(path).replace(/(\/m\/[^/]+)?(\/(pins|members|notice|invite|who\/[^/]+))?\/?$/, '');

/** The row an address names, or undefined. */
export function rowFor(route, rows) {
  if (route.kind === 'r') return rows.find((r) => r.id === route.id);
  if (route.kind === 'dm') return rows.find((r) => r.kind === 'dm' && r.members.length === 1 && r.members[0].id === route.id);
  return undefined;
}
