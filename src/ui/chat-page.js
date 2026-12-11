// The Chat app (SPEC 7): the person's rooms and the open conversation, live, in the
// accepted design.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, EmptyState, InfoBar, Loading, ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { openSettings } from '../lib/settings-link.js';
import { Problem, useServer } from './server.js';
import { person as toPerson } from '../lib/view.js';
import { roomRules } from '../lib/actions.js';
import { allRows, sidebar } from '../lib/rooms.js';
import { adminPath, newRoomPath, notificationsPath, panelPath, parsePath, pathFor, plainPath, rowFor, threadsPath } from '../lib/route.js';
import { timePreference } from '../lib/preferences.js';
import { setTimePreference } from '../lib/timeline.js';
import { pinPath } from '../lib/pins.js';
import { setBadge } from '../lib/background.js';
import { adminAccess, privilege } from '../lib/admin.js';
import { sidebarTarget } from '../lib/links.js';
import { activeCalls, roomCall } from '../lib/calls.js';
import { CallBanner, callActions, useHostCall } from './calls.js';
import { customStatus } from '../lib/status.js';
import { otherRelease, SERVER_RELEASE } from '../lib/version.js';
import { AdminPanel, Administration } from './admin.js';
import { BrowseRooms, NewMessage } from './browse.js';
import { NewRoom } from './new-room.js';
import { Conversation } from './conversation.js';
import { Thread } from './thread.js';
import { NARROW, useLasting, useReactive, useSubscription, useWidth } from './hooks.js';
import { RoomHeader } from './menu.js';
import { ChatList, RoomFace } from './chat-list.js';
import { ChatTabs } from './chat-tabs.js';
import { previewsOf } from '../lib/previews.js';
import { Face, StatusMark } from './parts.js';
import { Notifications } from './notifications.js';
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
import { tr } from '../lib/i18n.js';
import { announced, meetingServer, openMeeting } from '../lib/meetings.js';

const NOBODY = { subscribe: () => () => {} };

const statusLine = (status) => (status ? `${status.emoji} ${status.text}` : undefined);

const middle = (child) => h('div', { style: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: 0 } }, child);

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
    return {
      loading: server.roomList.isLoading,
      all: sidebar(common),
      found: sidebar({ ...common, query }),
      rooms,
      stamps: Object.fromEntries(rooms.map((r) => [r.id, String(r.lastMessageAt ?? '')])),
      faces,
      statuses,
      attention: server.notifications.hasLoaded ? server.notifications.importantUnreadNotificationCount : null,
      maySend: !!server.permissions.canStartDMs,
      invites: route.panel === 'members' && !!roomRules(server.projection.rooms.get(route.id))?.invite,
      removes: route.panel === 'who' && !!roomRules(server.projection.rooms.get(route.id))?.remove,
      calls: activeCalls(server.projection.activeCalls),
      callRights: Object.fromEntries(rooms.map((r) => { const may = roomRules(server.projection.rooms.get(r.id)).may; return [r.id, `${may.callJoin ? 'j' : ''}${may.callStart ? 's' : ''}`]; })),
      status: server.connection.status,
      version: server.serverInfo.version,
      admin: !!server.permissions.canManageServer,
      mode: privilege(server.projection.viewer),
      access: adminAccess(server.permissions, privilege(server.projection.viewer)),
      layout: route.view === 'admin' ? JSON.stringify(server.roomList.roomGroups) : '',
      // Where one may create a room.
      makes: server.roomList.roomGroups.filter((g) => g.viewerCanCreateRoom).map((g) => ({ id: g.id, name: g.name })),
    };
  }, [server, query, addresses, pictures, route.panel, route.id, route.view]);

  const previews = server ? previewsOf(server) : null;
  const [, redraw] = useState(0);
  useEffect(() => previews?.subscribe(() => redraw((n) => n + 1)), [previews]);
  // Each conversation's last message, read again when something newer was written there.
  useEffect(() => {
    if (!previews || !data) return;
    for (const [id, stamp] of Object.entries(data.stamps)) previews.want(id, stamp);
  }, [previews, data?.stamps]);
  const away = useLasting(!!data && data.status !== 'connected', 1500);
  const [meets, setMeets] = useState('');
  useEffect(() => { meetingServer(getApi()).then(setMeets); }, []);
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

  if (problem) return h(Problem, { problem, retry });
  if (!data || data.loading) return h('div', { style: { display: 'flex', height: '100%' } }, middle(h(Loading, { label: tr('Opening Chat') })));

  const open = rowFor(route, allRows(data.all));
  // Chat's settings are in the webmail's Settings; everything else is a place of this page.
  const show = (to) => {
    setMenu(false);
    if (parsePath(to).view === 'settings') void openSettings(getApi(), to);
    else void getApi().ui.openPage('chat', to);
  };
  const go = (row, thread) => show(pathFor(row, thread));
  const leave = async (row) => {
    const sure = await getApi().ui.confirm({ title: tr('Leave #{0}?', row.name), message: tr('You can join it again from “Browse rooms”.'), confirmLabel: tr('Leave') });
    if (!sure) return;
    services.rooms.leaveRoom(row.id).then(() => { services.last.set(''); show(''); })
      .catch(() => getApi().toast.error(tr('#{0} couldn’t be left.', row.name)));
  };
  const face = (row, size, ring) => {
    const first = data.faces.get(row.members[0]?.id) ?? { name: row.name, email: row.id };
    return h(Face, { person: first, size, presence: row.members.length === 1, ring });
  };
  // A room one isn't in, reached by its address: it can be joined there.
  const outside = !open && route.kind === 'r' ? data.rooms.find((r) => r.id === route.id && !r.viewerIsMember && r.viewerCanJoinRoom) : null;
  const toLink = (link) => ({ key: link.id, label: link.name, icon: 'external-link', onClick: () => {
    const to = sidebarTarget(link.url, web);
    if (to?.app) show(to.app);
    else if (to) Promise.resolve(getApi().ui.openExternalUrl(to.external)).catch(() => getApi().toast.error(tr('The link couldn’t be opened.')));
    else getApi().toast.error(tr('The link couldn’t be opened.'));
  } });
  const previewLine = (row, last) => {
    if (row.invited) return tr('Invitation');
    if (!last) return row.description || tr('No messages yet');
    const text = last.text || (last.file ? `📎 ${last.file}` : '');
    if (last.actorId === server.viewerId) return `${tr('You')}: ${text}`;
    const known = data.faces.get(last.actorId)?.name ?? last.actor?.displayName ?? last.actor?.login;
    // In a direct message with one person, the name above says who.
    return known && !(row.kind === 'dm' && row.members.length === 1) ? `${known.split(' ')[0]}: ${text}` : text;
  };
  const toRow = (row) => {
    const last = previews.get(row.id);
    return {
      id: row.id, kind: row.kind, label: row.name, active: open?.id === row.id, unread: row.unread, count: row.important || row.others || undefined, onClick: () => go(row),
      lead: row.kind === 'dm' ? face(row, 'lg') : h(RoomFace, { id: row.id, icon: row.invited ? 'mail' : 'hash' }),
      mark: row.kind === 'dm' && row.members.length === 1 ? h(StatusMark, { status: data.statuses.get(row.members[0].id) }) : null,
      preview: previewLine(row, last), at: last?.at ?? null,
    };
  };
  const links = query ? [] : data.found.groups.flatMap((g) => g.entries.filter((e) => e.kind === 'link').map(toLink));
  // An open direct message is listed before anything is written in it.
  const fresh = !query && open && data.all.hidden.some((r) => r.id === open.id) ? [open] : [];
  const listed = [...fresh, ...data.found.groups.flatMap((g) => g.rows), ...data.found.direct].map(toRow);
  const latest = (r) => (r.at ? Date.parse(r.at) : 0);
  // The latest first; the sort keeps the server's order among those never written in.
  const rows = listed.sort((a, b) => latest(b) - latest(a));
  const make = data.makes.length ? { icon: 'users-group', label: tr('New room'), onClick: () => show(newRoomPath()) } : null;
  const menuColumn = h(ChatList, {
    narrow, query, onQuery: setQuery, rows, links, tabs: meets ? h(ChatTabs, { on: 'chats' }) : null, onClose: open || route.view || outside ? () => setMenu(false) : undefined,
    actions: [
      h(ToolbarButton, { key: 'notifications', icon: data.attention ? 'bell-ringing' : 'bell', label: data.attention ? tr('Notifications ({0})', data.attention) : tr('Notifications'), compact: true, active: route.view === 'notifications', onClick: () => show(notificationsPath()) }),
      data.maySend ? h(ToolbarButton, { key: 'new', icon: 'edit', label: tr('New message'), compact: true, active: route.view === 'new', onClick: () => show('new') }) : null,
    ],
    menu: [
      make,
      { icon: 'list-search', label: tr('Browse rooms'), onClick: () => show('browse') },
      { icon: 'search', label: tr('Search'), onClick: () => show('search') },
      { icon: 'messages', label: tr('Threads'), onClick: () => show(threadsPath()) },
      // One's status is in the webmail's account menu (lib/status-menu.js), one's settings
      // in its Settings (ui/settings-section.js).
      data.access.offered ? { icon: data.mode.active ? 'shield-check' : 'shield', label: tr('Administration'), onClick: () => show(adminPath()) } : null,
    ].filter(Boolean),
    empty: query ? tr('Nothing by that name.') : tr('You aren’t in any room yet.'),
  });

  const calls = services ? callActions(services, refresh) : null;
  // The open conversation's call: what the header and the bar below it offer.
  const rights = open ? data.callRights[open.id] ?? '' : '';
  const call = open && !open.invited ? roomCall({ roomId: open.id, may: { callJoin: rights.includes('j'), callStart: rights.includes('s') }, active: data.calls.get(open.id), host }) : null;
  const join = () => calls.join(open.id, open.kind === 'dm' ? open.name : `#${open.name}`);
  const noMeeting = () => getApi().toast.error(tr('The meeting couldn’t be opened.'));
  // The room's own meeting; the room is told, unless it was within the hour.
  const meetHere = async () => {
    const name = open.kind === 'dm' ? open.name : `#${open.name}`;
    try {
      const invite = await openMeeting(getApi(), { room: open.id, name: open.kind === 'dm' ? 'direct' : open.name }, name);
      const events = server.rooms.messages(open.id).events;
      if (!announced(events, invite)) void services.outbox.send({ roomId: open.id, body: `📹 ${tr('Meeting')}: ${invite}` });
    } catch { noMeeting(); }
  };
  const screen = { server, services, narrow, onMenu: () => setMenu(true), onOpen: (roomId) => { setComing(roomId); show(`r/${roomId}`); } };
  const opening = !open && !!coming && route.id === coming;  // the list hasn't caught up yet
  const invited = open?.invited ? data.rooms.find((r) => r.id === open.id) : null;
  const empty = outside && !opening
    ? { icon: 'hash', title: tr('You aren’t in #{0}', outside.name), description: outside.description || undefined, actions: h(Button, { onClick: () => services.rooms.joinRoom(outside.id).catch(() => getApi().toast.error(tr('#{0} couldn’t be joined.', outside.name))) }, tr('Join')) }
    : { icon: 'messages', title: route.id ? tr('This conversation isn’t in your list') : tr('Choose a room'), description: route.id ? tr('You may have left it, or the address is wrong.') : tr('Your rooms and direct messages are in the menu.') };
  const list = { ...screen, route, show };
  const conversations = [...data.all.groups.flatMap((g) => g.rows), ...data.all.direct];
  const next = () => {
    const to = nextUnread(server.notifications.occurrences, conversations, { current: open?.id });
    if (!to) { getApi().toast.info(tr('No unread notifications.')); return; }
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
        else services.rooms.startDM([item.person.id]).then((room) => screen.onOpen(room.id)).catch(() => getApi().toast.error(tr('The direct message couldn’t be started.')));
      } });
  };
  const main = route.view === 'browse' ? h(BrowseRooms, { ...screen, rooms: data.rooms, onNew: data.makes.length ? () => show(newRoomPath()) : undefined })
    : route.view === 'new-room' ? h(NewRoom, { ...screen, key: route.group ?? '', groups: data.makes, groupId: route.group })
    : route.view === 'new' ? h(NewMessage, screen)
    : route.view === 'notifications' ? h(Notifications, list)
    : route.view === 'threads' ? h(Threads, list)
    // An address from before the settings moved. No redirect: the way back would lead here again.
    : route.view === 'settings' ? middle(h(EmptyState, { icon: 'settings', title: tr('Chat’s settings are in Settings'), actions: h(Button, { icon: 'settings', onClick: () => void openSettings(getApi(), path) }, tr('Open settings')) }))
    : route.view === 'search' ? h(Search, { ...list, all: data.all })
    : route.view === 'admin' ? h(Administration, { ...list, access: data.access, mode: data.mode, layout: data.layout, rooms: data.rooms })
      : h('section', { 'aria-label': open?.name ?? 'Chat', style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' } },
        open ? h(RoomHeader, { narrow, onMenu: () => setMenu(true), title: open.name, topic: open.kind === 'dm' && open.members.length === 1 ? statusLine(data.statuses.get(open.members[0].id)) : open.description, icon: 'hash', lead: open.kind === 'dm' ? face(open, 'md') : h(RoomFace, { id: open.id, size: 38 }) },
          open.invited ? null : h(RoomActions, { server, services, row: open, route, show, onLeave: open.leave ? () => leave(open) : undefined, onMeet: meets ? meetHere : undefined }))
          // A phone needs its way back to the menu from a room not yet joined, too.
          : narrow && outside ? h(RoomHeader, { narrow, onMenu: () => setMenu(true), title: outside.name, icon: 'hash' }) : null,
        call ? h(CallBanner, { call, viewerId: server.viewerId, onJoin: join, onShow: calls.show, onLeave: calls.leave }) : null,
        open && !open.invited && open.kind !== 'dm' ? h(NoticeBanner, { key: `notice ${open.id}`, server, services, roomId: open.id, onOpen: () => show(panelPath(open, 'notice')) }) : null,
        invited ? middle(h(Invitation, { server, services, room: invited, onJoined: screen.onOpen, onDeclined: () => { services.last.set(''); show(''); } }))
          : open && !open.invited
            ? h(Conversation, { key: open.id, server, services, roomId: open.id, name: open.name, about: open.kind === 'dm' ? undefined : open.description, direct: open.kind === 'dm', unread: open.unread, narrow, at: route.thread ? undefined : route.message, onOpenThread: (id) => go(open, id), onPerson: (id) => show(panelPath(open, 'who', id)) })
            : middle(opening || open ? h(Loading, { label: tr('Opening the conversation') }) : h(EmptyState, empty)));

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
    away ? h(InfoBar, { tone: 'warning', icon: 'plug-connected-x', compact: true, title: tr('Reconnecting to Chat…') }) : null,
    data.admin && otherRelease(data.version) ? h(InfoBar, { tone: 'warning', icon: 'alert-triangle', compact: true, title: tr('The Chat server is version {0}; this app is built for {1}. Update them together.', data.version, SERVER_RELEASE) }) : null,
    h('div', { style: { flex: 1, minHeight: 0, display: 'flex' } },
      narrow ? (menu || (!open && !route.view && !outside && !opening) ? menuColumn : aside ?? main)
        : [h('div', { key: 'menu', style: { display: 'flex' } }, menuColumn), h('div', { key: 'main', style: { display: 'flex', flex: 1, minWidth: 0 } }, main), aside]),
    switching ? switcher() : null);
}
