// The Chat app (SPEC 7): the person's rooms and the open conversation, live, in the
// accepted design.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, EmptyState, InfoBar, Loading, ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { openSession, signedIn } from '../lib/session.js';
import { conversationServices } from '../lib/services.js';
import { person as toPerson } from '../lib/view.js';
import { roomRules } from '../lib/actions.js';
import { allRows, sidebar } from '../lib/rooms.js';
import { adminPath, notificationsPath, panelPath, parsePath, pathFor, plainPath, rowFor, settingsPath, threadsPath } from '../lib/route.js';
import { timePreference } from '../lib/preferences.js';
import { setTimePreference } from '../lib/timeline.js';
import { pinPath } from '../lib/pins.js';
import { setBadge } from '../lib/background.js';
import { adminAccess, privilege } from '../lib/admin.js';
import { sidebarTarget } from '../lib/links.js';
import { activeCalls, roomCall } from '../lib/calls.js';
import { CallBanner, callActions, useHostCall } from './calls.js';
import { customStatus, presenceOf } from '../lib/status.js';
import { otherRelease, SERVER_RELEASE } from '../lib/version.js';
import { AdminPanel, Administration } from './admin.js';
import { BrowseRooms, NewMessage } from './browse.js';
import { Conversation } from './conversation.js';
import { Thread } from './thread.js';
import { NARROW, useLasting, useReactive, useSubscription, useWidth } from './hooks.js';
import { Menu, RoomHeader } from './menu.js';
import { Face, StatusMark } from './parts.js';
import { Notifications } from './notifications.js';
import { Settings } from './settings.js';
import { StatusPopover } from './status.js';
import { Threads } from './threads.js';
import { nextUnread } from '../lib/next.js';
import { catalogue } from '../lib/switcher.js';
import { Search } from './search.js';
import { useShortcuts } from './shortcuts.js';
import { Switcher } from './switcher.js';
import { Invitation, InvitePanel } from './invite.js';
import { MembersPanel, ProfilePanel } from './members.js';
import { NoticeBanner, NoticePanel } from './notice.js';
import { PinsPanel } from './pins.js';
import { RoomActions } from './room-actions.js';
import { MessageStyles } from './styles.js';

const PROBLEMS = {
  'no-access': { icon: 'lock', title: 'Chat isn’t available', description: 'Your account may not have Chat, or the service can’t be reached. Try again in a minute.' },
  unreachable: { icon: 'plug-connected-x', title: 'Chat can’t be reached', description: 'The server didn’t answer. Your messages are safe.' },
  ended: { icon: 'lock', title: 'Chat isn’t available for your account', description: 'You were signed out of Chat.' },
};

const NOBODY = { subscribe: () => () => {} };

const statusLine = (status) => (status ? `${status.emoji} ${status.text}` : undefined);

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
      const { server, ...session } = await openSession(getApi());
      stop = server.onSessionEnded(() => live && setState({ server: null, problem: 'ended' }));
      await signedIn(server);
      const services = conversationServices(server, { storage: getApi().storage, ...session });
      if (live) setState({ server, services, problem: null });
    })().catch((error) => { if (live) setState({ server: null, problem: error?.message === 'no-access' ? 'no-access' : 'unreachable' }); });
    return () => { live = false; stop(); };
  }, [attempt]);
  return { ...state, retry: () => setAttempt((n) => n + 1) };
}

export function ChatPage({ path }) {
  const { server, services, problem, retry } = useServer();
  const width = useWidth();
  const narrow = width < NARROW;
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState(false);
  const route = parsePath(path);
  useEffect(() => { setMenu(false); }, [path]);
  const addresses = useSubscription(services?.people ?? NOBODY, () => services?.people.addresses);
  const pictures = useSubscription(services?.avatars ?? NOBODY, () => services?.avatars.version());

  const data = useReactive(() => {
    if (!server) return null;
    const me = server.viewerUser;
    // Before anything with a time is drawn.
    setTimePreference(timePreference(me?.settings));
    const rooms = server.roomList.rooms;
    const unread = (id) => server.projection.rooms.get(id)?.viewerState?.hasUnread === true;
    const common = { rooms, groups: server.roomList.roomGroups, viewerId: server.viewerId, unread, counts: server.notifications.roomUnreadCounts, important: server.notifications.roomImportantUnreadCounts };
    const picture = (m) => services.avatars.address(m.id === me?.id ? me.avatarUrl : server.projection.users.get(m.id)?.user?.avatarUrl ?? m.avatarUrl);
    const person = (m) => toPerson(m.id, m, { addresses, presence: server.presence.get(m.id), picture: picture(m) });
    const members = rooms.flatMap((r) => r.members ?? []);
    const faces = new Map(members.map((m) => [m.id, person(m)]));
    // The live user carries the status; a member of the room list may lag behind.
    const statusOf = (id, known) => customStatus(server.projection.users.get(id)?.user ?? known);
    const statuses = new Map(members.map((m) => [m.id, statusOf(m.id, m)]));
    const mine = me ? statusOf(me.id, me) : null;
    const stored = (server.projection.users.get(server.viewerId)?.user ?? me)?.customStatus?.text;
    const { preference } = services.presence;
    return {
      loading: server.roomList.isLoading,
      all: sidebar(common),
      found: sidebar({ ...common, query }),
      rooms,
      faces,
      statuses,
      mine: mine && { ...mine, raw: stored },
      chosen: { ready: preference.ready, status: preference.status },
      attention: server.notifications.hasLoaded ? server.notifications.importantUnreadNotificationCount : null,
      maySend: !!server.permissions.canStartDMs,
      invites: route.panel === 'members' && !!roomRules(server.projection.rooms.get(route.id))?.invite,
      removes: route.panel === 'who' && !!roomRules(server.projection.rooms.get(route.id))?.remove,
      calls: activeCalls(server.projection.activeCalls),
      callRights: Object.fromEntries(rooms.map((r) => { const may = roomRules(server.projection.rooms.get(r.id)).may; return [r.id, `${may.callJoin ? 'j' : ''}${may.callStart ? 's' : ''}`]; })),
      me: me ? person(me) : null,
      status: server.connection.status,
      version: server.serverInfo.version,
      admin: !!server.permissions.canManageServer,
      mode: privilege(server.projection.viewer),
      access: adminAccess(server.permissions, privilege(server.projection.viewer)),
      layout: route.view === 'admin' ? JSON.stringify(server.roomList.roomGroups) : '',
    };
  }, [server, query, addresses, pictures, route.panel, route.id, route.view]);

  const away = useLasting(!!data && data.status !== 'connected', 1500);
  const { host, refresh } = useHostCall(data ? [...data.calls].map(([id, c]) => `${id}:${c.people.length}`).join(' ') : '');
  // The app bar's count follows what is read here at once.
  useEffect(() => { if (data?.attention != null) setBadge(getApi(), data.attention).catch(() => {}); }, [data?.attention]);
  // Administrator powers end by themselves; the server ends them too.
  const until = data?.mode.active ? data.mode.until : null;
  useEffect(() => {
    if (!until) return undefined;
    const timer = setTimeout(() => { void server.expirePrivilegedMode(); }, Math.max(0, until - Date.now()) + 1000);
    return () => clearTimeout(timer);
  }, [server, until]);
  const web = useSubscription(services?.people ?? NOBODY, () => services?.people.web);
  const [mineAt, setMineAt] = useState(null);             // one's status: the button it opens at
  const [coming, setComing] = useState(null);             // a room just joined or started
  const [switching, setSwitching] = useState(false);      // the quick switcher is open
  const keys = useRef({});
  useShortcuts({ switcher: () => keys.current.switcher?.(), search: () => keys.current.search?.(), next: () => keys.current.next?.() });

  // Opened without an address, a computer shows the conversation open last. A phone shows
  // the menu.
  const ready = !!data && !data.loading;
  const restored = useRef(false);
  useEffect(() => {
    if (!ready || restored.current) return;
    restored.current = true;
    if (path.replace(/\//g, '') || narrow) return;
    services.last.get().then((last) => {
      if (last && rowFor(parsePath(last), allRows(data.all))) void getApi().ui.openPage('chat', last);
    });
  }, [ready]);
  // A link to a message, or a panel beside the room, isn't where one was.
  useEffect(() => { if (services && route.id) services.last.set(plainPath(path)); }, [services, path]);
  const openId = data ? rowFor(route, allRows(data.all))?.id : undefined;
  useEffect(() => { if (openId) services.recents.add(`room ${openId}`); }, [openId]);

  if (problem) {
    const text = PROBLEMS[problem];
    return h('div', { 'data-testid': 'problem', style: { display: 'flex', height: '100%' } }, middle(h(EmptyState, { ...text, actions: h(Button, { icon: 'refresh', onClick: retry }, 'Retry') })));
  }
  if (!data || data.loading) return h('div', { style: { display: 'flex', height: '100%' } }, middle(h(Loading, { label: 'Opening Chat' })));

  const open = rowFor(route, allRows(data.all));
  const show = (to) => { setMenu(false); void getApi().ui.openPage('chat', to); };
  const go = (row, thread) => show(pathFor(row, thread));
  const leave = async (row) => {
    const sure = await getApi().ui.confirm({ title: `Leave #${row.name}?`, message: 'You can join it again from “Browse rooms”.', confirmLabel: 'Leave' });
    if (!sure) return;
    services.rooms.leaveRoom(row.id).then(() => { services.last.set(''); show(''); })
      .catch(() => getApi().toast.error(`#${row.name} couldn’t be left.`));
  };
  const face = (row, size, ring) => {
    const first = data.faces.get(row.members[0]?.id) ?? { name: row.name, email: row.id };
    return h(Face, { person: first, size, presence: row.members.length === 1, ring });
  };
  const toRow = (row) => ({
    key: row.id, label: row.name, active: open?.id === row.id, unread: row.unread, count: row.important || undefined, others: row.others || undefined, onClick: () => go(row),
    call: host.available && data.calls.has(row.id),
    ...(row.kind === 'dm' ? { lead: face(row, 'xs', 'secondary'), mark: row.members.length === 1 ? h(StatusMark, { status: data.statuses.get(row.members[0].id) }) : null } : { icon: row.invited ? 'mail' : 'hash' }),
  });
  // A room one isn't in, reached by its address: it can be joined there.
  const outside = !open && route.kind === 'r' ? data.rooms.find((r) => r.id === route.id && !r.viewerIsMember && r.viewerCanJoinRoom) : null;
  const toLink = (link) => ({ key: link.id, label: link.name, icon: 'external-link', onClick: () => {
    const to = sidebarTarget(link.url, web);
    if (to?.app) show(to.app);
    else if (to) Promise.resolve(getApi().ui.openExternalUrl(to.external)).catch(() => getApi().toast.error('The link couldn’t be opened.'));
    else getApi().toast.error('The link couldn’t be opened.');
  } });
  const sections = data.found.groups.map((g) => ({ id: g.id, label: g.name, rows: g.entries.map((e) => (e.kind === 'link' ? toLink(e) : toRow(e))) }));
  // An open direct message is listed before anything is written in it.
  const fresh = !query && open && data.all.hidden.some((r) => r.id === open.id) ? [open] : [];
  const directs = [...fresh, ...data.found.direct];
  const write = data.maySend ? h(ToolbarButton, { icon: 'plus', label: 'New direct message', compact: true, onClick: () => show('new') }) : null;
  if (directs.length || (write && !query)) sections.push({ id: 'direct', label: 'Direct messages', action: write, rows: directs.map(toRow) });
  const menuColumn = h(Menu, {
    narrow, query, onQuery: setQuery, sections, onClose: open || route.view || outside ? () => setMenu(false) : undefined,
    actions: [
      h(ToolbarButton, { key: 'browse', icon: 'list-search', label: 'Browse rooms', compact: true, active: route.view === 'browse', onClick: () => show('browse') }),
      data.maySend ? h(ToolbarButton, { key: 'new', icon: 'edit', label: 'New message', compact: true, active: route.view === 'new', onClick: () => show('new') }) : null,
    ],
    empty: sections.length ? null : query ? 'Nothing by that name.' : 'You aren’t in any room yet.',
    top: query ? [] : [
      { key: 'notifications', icon: 'bell', label: 'Notifications', active: route.view === 'notifications', unread: !!data.attention, count: data.attention || undefined, onClick: () => show(notificationsPath()) },
      { key: 'search', icon: 'search', label: 'Search', active: route.view === 'search', onClick: () => show('search') },
      { key: 'threads', icon: 'messages', label: 'Threads', active: route.view === 'threads', onClick: () => show(threadsPath()) },
    ],
    // Your face shows what others see of you; the words, what you chose.
    me: data.me ? {
      person: { ...data.me, presence: data.chosen.ready ? presenceOf(data.chosen.status)?.dot : undefined },
      status: away ? 'Reconnecting…' : [data.chosen.ready ? presenceOf(data.chosen.status)?.label : 'Connected', data.mine?.text].filter(Boolean).join(' · '),
      mark: data.mine, onClick: (e) => setMineAt(e.currentTarget),
    } : null,
    meActions: [
      data.access.offered ? h(ToolbarButton, { key: 'admin', icon: data.mode.active ? 'shield-check' : 'shield', label: 'Administration', compact: true, active: route.view === 'admin', onClick: () => show(adminPath()) }) : null,
      h(ToolbarButton, { key: 'settings', icon: 'settings', label: 'Settings', compact: true, active: route.view === 'settings', onClick: () => show(settingsPath()) }),
    ],
  });

  const calls = services ? callActions(services, refresh) : null;
  // The open conversation's call: what the header and the bar below it offer.
  const rights = open ? data.callRights[open.id] ?? '' : '';
  const call = open && !open.invited ? roomCall({ roomId: open.id, may: { callJoin: rights.includes('j'), callStart: rights.includes('s') }, active: data.calls.get(open.id), host }) : null;
  const join = () => calls.join(open.id, open.kind === 'dm' ? open.name : `#${open.name}`);
  const screen = { server, services, narrow, onMenu: () => setMenu(true), onOpen: (roomId) => { setComing(roomId); show(`r/${roomId}`); } };
  const opening = !open && !!coming && route.id === coming;  // the list hasn't caught up yet
  const invited = open?.invited ? data.rooms.find((r) => r.id === open.id) : null;
  const empty = outside && !opening
    ? { icon: 'hash', title: `You aren’t in #${outside.name}`, description: outside.description || undefined, actions: h(Button, { onClick: () => services.rooms.joinRoom(outside.id).catch(() => getApi().toast.error(`#${outside.name} couldn’t be joined.`)) }, 'Join') }
    : { icon: 'messages', title: route.id ? 'This conversation isn’t in your list' : 'Choose a room', description: route.id ? 'You may have left it, or the address is wrong.' : 'Your rooms and direct messages are in the menu.' };
  const list = { ...screen, route, show };
  const conversations = [...data.all.groups.flatMap((g) => g.rows), ...data.all.direct];
  const next = () => {
    const to = nextUnread(server.notifications.occurrences, conversations, { current: open?.id });
    if (!to) { getApi().toast.info('No unread notifications.'); return; }
    services.seen.expect(to.eventId, to.ids);
    show(to.path);
  };
  keys.current = { switcher: () => setSwitching((on) => !on), search: () => show(open && !open.invited ? `search/in/${encodeURIComponent(open.id)}` : 'search'), next };
  const switcher = () => {
    // People already written to are found by their conversation.
    const written = new Set(allRows(data.all).filter((r) => r.kind === 'dm' && r.members.length === 1).map((r) => r.members[0].id));
    const known = data.maySend ? [...(server.projection.users.values?.() ?? [])].map((e) => e.user).filter((u) => u?.id && !u.deleted && !u.bot && !u.isBot && !written.has(u.id) && u.id !== server.viewerId) : [];
    return h(Switcher, { services, narrow, items: catalogue({ rows: allRows(data.all), people: known }), names: new Map(conversations.map((r) => [r.id, r.kind === 'dm' ? r.name : `#${r.name}`])),
      onClose: () => setSwitching(false), onNext: next, onMessage: show,
      onChoose: (item) => {
        if (item.path) show(item.path);
        else if (item.row) go(item.row);
        else services.rooms.startDM([item.person.id]).then((room) => screen.onOpen(room.id)).catch(() => getApi().toast.error('The direct message couldn’t be started.'));
      } });
  };
  const main = route.view === 'browse' ? h(BrowseRooms, { ...screen, rooms: data.rooms })
    : route.view === 'new' ? h(NewMessage, screen)
    : route.view === 'notifications' ? h(Notifications, list)
    : route.view === 'threads' ? h(Threads, list)
    : route.view === 'settings' ? h(Settings, { ...list, all: data.all, onDevices: host.available ? calls.settings : undefined })
    : route.view === 'search' ? h(Search, { ...list, all: data.all })
    : route.view === 'admin' ? h(Administration, { ...list, access: data.access, mode: data.mode, layout: data.layout, rooms: data.rooms })
      : h('section', { 'aria-label': open?.name ?? 'Chat', style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' } },
        open ? h(RoomHeader, { narrow, onMenu: () => setMenu(true), title: open.name, topic: open.kind === 'dm' && open.members.length === 1 ? statusLine(data.statuses.get(open.members[0].id)) : open.description, icon: 'hash', lead: open.kind === 'dm' ? face(open, 'sm') : undefined },
          open.invited ? null : h(RoomActions, { server, services, row: open, route, show, onLeave: open.leave ? () => leave(open) : undefined, onCall: call?.join ? join : undefined }))
          // A phone needs its way back to the menu from a room not yet joined, too.
          : narrow && outside ? h(RoomHeader, { narrow, onMenu: () => setMenu(true), title: outside.name, icon: 'hash' }) : null,
        call ? h(CallBanner, { call, viewerId: server.viewerId, onJoin: join, onShow: calls.show, onLeave: calls.leave }) : null,
        open && !open.invited && open.kind !== 'dm' ? h(NoticeBanner, { key: `notice ${open.id}`, server, services, roomId: open.id, onOpen: () => show(panelPath(open, 'notice')) }) : null,
        invited ? middle(h(Invitation, { server, services, room: invited, onJoined: screen.onOpen, onDeclined: () => { services.last.set(''); show(''); } }))
          : open && !open.invited
            ? h(Conversation, { key: open.id, server, services, roomId: open.id, name: open.name, direct: open.kind === 'dm', unread: open.unread, narrow, at: route.thread ? undefined : route.message, onOpenThread: (id) => go(open, id), onPerson: (id) => show(panelPath(open, 'who', id)) })
            : middle(opening || open ? h(Loading, { label: 'Opening the conversation' }) : h(EmptyState, empty)));

  const member = open && !open.invited ? open : null;
  const thread = member && route.thread
    ? h(Thread, { key: `${open.id} ${route.thread}`, server, services, roomId: open.id, threadId: route.thread, at: route.message, narrow, onClose: () => go(open), onPerson: (id) => show(panelPath(open, 'who', id)) }) : null;
  /** The column beside the conversation that the address names. */
  const panel = () => {
    if (!member || route.thread || !route.panel) return null;
    const beside = { key: `${route.panel} ${member.id}`, server, services, roomId: member.id, narrow, onClose: () => go(member) };
    if (route.panel === 'pins') {
      return h(PinsPanel, { ...beside, onOpen: (pin) => {
        // Beside the room the list stays; on a phone the message takes its place.
        const to = `${pinPath(pathFor(member), pin)}${pin.threadId || narrow ? '' : '/pins'}`;
        show(to);
        if (route.message === pin.id) services.jumps.emit({ roomId: member.id, threadId: pin.threadId, id: pin.id });
      } });
    }
    if (route.panel === 'members') return h(MembersPanel, { ...beside, onPerson: (id) => show(panelPath(member, 'who', id)), onInvite: member.kind !== 'dm' && data.invites ? () => show(panelPath(member, 'invite')) : undefined });
    if (route.panel === 'who') {
      return h(ProfilePanel, { ...beside, key: `who ${route.who}`, userId: route.who, maySend: data.maySend, onOpen: screen.onOpen,
        onBack: member.kind === 'dm' && member.members.length === 1 ? undefined : () => show(panelPath(member, 'members')),
        onRemove: member.kind !== 'dm' && data.removes ? () => show(adminPath('removal', route.who, member.id)) : undefined });
    }
    if (member.kind === 'dm') return null;
    if (route.panel === 'notice') return h(NoticePanel, beside);
    return h(InvitePanel, { ...beside, name: member.name });
  };
  const editing = route.view === 'admin' && route.edit
    ? h(AdminPanel, { key: `${route.edit.what} ${route.edit.id}`, server, services, route, access: data.access, mode: data.mode, rooms: data.rooms, narrow, show }) : null;
  const aside = editing ?? thread ?? panel();

  // A file dropped beside a conversation must not replace the app with itself.
  const keep = (e) => { if ([...(e.dataTransfer?.types ?? [])].includes('Files')) e.preventDefault(); };
  return h('div', { 'data-testid': 'chat', onDragOver: keep, onDrop: keep, style: { display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)', fontSize: 14 } },
    h(MessageStyles),
    away ? h(InfoBar, { tone: 'warning', icon: 'plug-connected-x', compact: true, title: 'Reconnecting to Chat…' }) : null,
    data.admin && otherRelease(data.version) ? h(InfoBar, { tone: 'warning', icon: 'alert-triangle', compact: true, title: `The Chat server is version ${data.version}; this app is built for ${SERVER_RELEASE}. Update them together.` }) : null,
    h('div', { style: { flex: 1, minHeight: 0, display: 'flex' } },
      narrow ? (menu || (!open && !route.view && !outside && !opening) ? menuColumn : aside ?? main)
        : [h('div', { key: 'menu', style: { display: 'flex' } }, menuColumn), h('div', { key: 'main', style: { display: 'flex', flex: 1, minWidth: 0 } }, main), aside]),
    switching ? switcher() : null,
    mineAt ? h(StatusPopover, { anchor: mineAt, narrow, services, presence: services.presence, chosen: data.chosen, current: data.mine, onClose: () => setMineAt(null) }) : null);
}
