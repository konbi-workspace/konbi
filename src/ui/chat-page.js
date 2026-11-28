// The Chat app (SPEC 7): the person's rooms in the accepted design, live. Reading and
// writing arrive with milestone M2; until then an opened room shows its name and topic.
import { createElement as h, useEffect, useState } from 'react';
import { Button, EmptyState, InfoBar, Loading } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { openSession, signedIn } from '../lib/session.js';
import { allRows, presenceName, sidebar } from '../lib/rooms.js';
import { parsePath, pathFor, rowFor } from '../lib/route.js';
import { otherRelease, SERVER_RELEASE } from '../lib/version.js';
import { NARROW, useLasting, useReactive, useWidth } from './hooks.js';
import { Menu, RoomHeader, side } from './menu.js';
import { Avatar } from './parts.js';

const PROBLEMS = {
  'no-access': { icon: 'lock', title: 'Chat isn’t available', description: 'Your account may not have Chat, or the service can’t be reached. Try again in a minute.' },
  unreachable: { icon: 'plug-connected-x', title: 'Chat can’t be reached', description: 'The server didn’t answer. Your messages are safe.' },
  ended: { icon: 'lock', title: 'Chat isn’t available for your account', description: 'You were signed out of Chat.' },
};

const middle = (child) => h('div', { style: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: 0 } }, child);

/** The signed-in server, or what is wrong, and a way to try again. */
function useServer() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ server: null, problem: null });
  useEffect(() => {
    let live = true;
    let stop = () => {};
    setState({ server: null, problem: null });
    (async () => {
      const { server } = await openSession(getApi());
      stop = server.onSessionEnded(() => live && setState({ server: null, problem: 'ended' }));
      await signedIn(server);
      if (live) setState({ server, problem: null });
    })().catch((error) => { if (live) setState({ server: null, problem: error?.message === 'no-access' ? 'no-access' : 'unreachable' }); });
    return () => { live = false; stop(); };
  }, [attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

export function ChatPage({ path }) {
  const { server, problem, retry } = useServer();
  const width = useWidth();
  const narrow = width < NARROW;
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState(false);
  const route = parsePath(path);
  useEffect(() => { setMenu(false); }, [path]);

  const data = useReactive(() => {
    if (!server) return null;
    const me = server.viewerUser;
    const rooms = server.roomList.rooms;
    const unread = (id) => server.projection.rooms.get(id)?.viewerState?.hasUnread === true;
    const common = { rooms, groups: server.roomList.roomGroups, viewerId: server.viewerId, unread, counts: server.notifications.roomUnreadCounts };
    const person = (m) => ({ id: m.id, name: m.displayName || m.login, email: m.login, presence: presenceName(server.presence.get(m.id) ?? m.presenceStatus) });
    const faces = new Map(rooms.flatMap((r) => r.members ?? []).map((m) => [m.id, person(m)]));
    return {
      loading: server.roomList.isLoading,
      all: sidebar(common),
      found: sidebar({ ...common, query }),
      faces,
      me: me ? person(me) : null,
      status: server.connection.status,
      version: server.serverInfo.version,
      admin: !!server.permissions.canManageServer,
    };
  }, [server, query]);

  const away = useLasting(!!data && data.status !== 'connected', 1500);

  if (problem) {
    const text = PROBLEMS[problem];
    return h('div', { 'data-testid': 'problem', style: { display: 'flex', height: '100%' } }, middle(h(EmptyState, { ...text, actions: h(Button, { icon: 'refresh', onClick: retry }, 'Retry') })));
  }
  if (!data || data.loading) return h('div', { style: { display: 'flex', height: '100%' } }, middle(h(Loading, { label: 'Opening Chat' })));

  const open = rowFor(route, allRows(data.all));
  const go = (row) => { setMenu(false); void getApi().ui.openPage('chat', pathFor(row)); };
  const face = (row, size, ring) => {
    const first = data.faces.get(row.members[0]?.id) ?? { name: row.name, email: row.id };
    return h(Avatar, { person: first, size, presence: row.members.length === 1, ring });
  };
  const toRow = (row) => ({
    key: row.id, label: row.name, active: open?.id === row.id, unread: row.unread, count: row.count || undefined, onClick: () => go(row),
    ...(row.kind === 'dm' ? { lead: face(row, 20, side) } : { icon: 'hash' }),
  });
  const sections = data.found.groups.map((g) => ({ id: g.id, label: g.name, rows: g.rows.map(toRow) }));
  if (data.found.direct.length) sections.push({ id: 'direct', label: 'Direct messages', rows: data.found.direct.map(toRow) });
  const menuColumn = h(Menu, {
    narrow, query, onQuery: setQuery, sections, onClose: open ? () => setMenu(false) : undefined,
    empty: sections.length ? null : query ? 'Nothing by that name.' : 'You aren’t in any room yet.',
    // No dot on your own face: setting and showing your presence comes with M3.
    me: data.me ? { person: { ...data.me, presence: undefined }, status: away ? 'Reconnecting…' : 'Connected' } : null,
  });

  const main = h('section', { 'aria-label': open?.name ?? 'Chat', style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' } },
    open ? h(RoomHeader, { narrow, onMenu: () => setMenu(true), title: open.name, topic: open.description, icon: 'hash', lead: open.kind === 'dm' ? face(open, 28) : undefined }) : null,
    middle(open
      ? h(EmptyState, { icon: 'messages', title: 'Messages come next', description: 'This version lists your rooms. Reading and writing arrive in the next one.' })
      : h(EmptyState, { icon: 'messages', title: route.id ? 'This conversation isn’t in your list' : 'Choose a room', description: route.id ? 'You may have left it, or the address is wrong.' : 'Your rooms and direct messages are in the menu.' })));

  return h('div', { 'data-testid': 'chat', style: { display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)', fontSize: 14 } },
    away ? h(InfoBar, { tone: 'warning', icon: 'plug-connected-x', compact: true, title: 'Reconnecting to Chat…' }) : null,
    data.admin && otherRelease(data.version) ? h(InfoBar, { tone: 'warning', icon: 'alert-triangle', compact: true, title: `The Chat server is version ${data.version}; this app is built for ${SERVER_RELEASE}. Update them together.` }) : null,
    h('div', { style: { flex: 1, minHeight: 0, display: 'flex' } },
      narrow ? (menu || !open ? menuColumn : main) : [h('div', { key: 'menu', style: { display: 'flex' } }, menuColumn), h('div', { key: 'main', style: { display: 'flex', flex: 1, minWidth: 0 } }, main)]));
}
