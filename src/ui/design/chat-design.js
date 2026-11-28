// The accepted Chat screen on made-up content (sample.js): menu, conversation, thread and
// message box in Bulwark's design (SPEC 7.1), the reference for the app. Nothing is read or sent.
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { BarButton, EmptyState, InfoBar, ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../../lib/host.js';
import { DIRECT, MESSAGES, PEOPLE, ROOMS } from './sample.js';
import { Face, Rule, line } from '../parts.js';
import { Message } from '../message.js';
import { Composer } from '../composer.js';
import { MessageStyles } from '../styles.js';
import { Menu, RoomHeader, header } from '../menu.js';
import { NARROW, useWidth } from '../hooks.js';

const names = (people) => people.map((p) => (p === 'you' ? 'Notes to self' : PEOPLE[p].name.split(' ')[0])).join(', ');
const directName = (d) => (d.people.length === 1 && d.people[0] !== 'you' ? PEOPLE[d.people[0]].name : names(d.people));

function SampleMenu({ narrow, current, unread, open, close }) {
  const [query, setQuery] = useState('');
  const match = (text) => text.toLowerCase().includes(query.trim().toLowerCase());
  const row = (id, rest) => ({ key: id, active: current === id, unread: unread[id] > 0, count: unread[id], onClick: () => open(id), ...rest });
  const add = (label) => h(ToolbarButton, { icon: 'plus', label, compact: true });
  return h(Menu, {
    narrow, query, onQuery: setQuery, onClose: close,
    actions: h(ToolbarButton, { icon: 'edit', label: 'New message', compact: true }),
    top: [{ key: 'notifications', icon: 'bell', label: 'Notifications', count: 1 }, { key: 'threads', icon: 'messages', label: 'Threads' }],
    sections: [
      { id: 'rooms', label: 'Rooms', action: add('Add a room'), rows: ROOMS.filter((r) => match(r.name)).map((r) => row(r.id, { icon: r.private ? 'lock' : 'hash', label: r.name })) },
      { id: 'direct', label: 'Direct messages', action: add('New direct message'), rows: DIRECT.filter((d) => match(directName(d))).map((d) => row(d.id, { label: directName(d),
        lead: h(Face, { person: PEOPLE[d.people[0]], size: 'xs', presence: d.people.length === 1, ring: 'secondary' }) })) },
    ],
    me: { person: { ...PEOPLE.you, presence: 'online' }, status: 'Sample content' },
    meActions: h(ToolbarButton, { icon: 'settings', label: 'Chat settings', compact: true }),
  });
}

/** A sample message as ui/message.js draws it, with the design's actions. */
function Sample({ message, grouped, inThread, onReact, onThread, openLink }) {
  const shown = useMemo(() => ({
    id: message.id, person: PEOPLE[message.who], time: message.time, body: message.body, mention: message.mention,
    attachments: message.image ? [{ name: message.image.name, src: message.image.src }]
      : message.file ? [{ ...message.file, actions: [{ icon: 'folder-plus', label: 'Save to Drive' }, { icon: 'download', label: 'Download' }] }] : [],
    reactions: message.reactions,
    thread: message.thread && !inThread ? { count: message.thread.count, last: message.thread.last, people: message.thread.people.map((p) => PEOPLE[p]), onOpen: () => onThread(message.id) } : null,
  }), [message, inThread]);
  const actions = inThread ? undefined : [
    { icon: 'mood-plus', label: 'React', onClick: () => onReact(message.id, '👍') },
    { icon: 'arrow-back-up', label: 'Reply' },
    { icon: 'message-circle', label: 'Reply in a thread', onClick: () => onThread(message.id) },
    { icon: 'dots', label: 'More' }];
  return h(Message, { message: shown, grouped, actions, onToggleReaction: (r) => onReact(message.id, r.emoji), onAddReaction: () => onReact(message.id, '🎉'), openLink });
}

const TOOLS = [
  { icon: 'paperclip', label: 'Attach a file' }, { icon: 'folder', label: 'Share from Drive' }, { icon: 'mood-smile', label: 'Emoji' },
  { icon: 'at', label: 'Mention someone' }, { icon: 'typography', label: 'Formatting' }];

function Timeline({ items, ...rest }) {
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [items.length, items[0]?.id]);
  const out = [];
  let previous = null;
  let marked = false;
  for (const m of items) {
    if (m.day !== previous?.day) out.push(h(Rule, { key: `day-${m.day}` }, m.day));
    if (m.unread && !marked) { out.push(h(Rule, { key: 'new', tone: 'new' }, 'New')); marked = true; }
    const grouped = previous && previous.who === m.who && previous.day === m.day && !m.unread && !m.mention;
    out.push(h(Sample, { key: m.id, message: m, grouped, ...rest }));
    previous = m;
  }
  return h('div', { style: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' } },
    h('div', { style: { flex: 1 } }), h('div', { style: { padding: '8px 0 12px' } }, out, h('div', { ref: end })));
}

function Thread({ root, narrow, close, onReact, onSend, openLink }) {
  return h('aside', { 'aria-label': 'Thread', style: { width: narrow ? '100%' : 360, flex: narrow ? 1 : '0 0 360px', display: 'flex', flexDirection: 'column', borderInlineStart: narrow ? 0 : line, minWidth: 0 } },
    h('div', { style: header },
      narrow ? h(ToolbarButton, { icon: 'arrow-left', label: 'Back', compact: true, onClick: close }) : null,
      h('span', { style: { flex: 1, fontWeight: 600, fontSize: 15 } }, 'Thread'),
      h(ToolbarButton, { icon: 'bell', label: 'Follow', compact: true }),
      narrow ? null : h(ToolbarButton, { icon: 'x', label: 'Close the thread', compact: true, onClick: close })),
    h('div', { style: { flex: 1, overflowY: 'auto', paddingTop: 8 } },
      h(Sample, { message: root, inThread: true, onReact, openLink }),
      h(Rule, null, `${root.thread?.replies.length ?? 0} replies`),
      (root.thread?.replies ?? []).map((m) => h(Sample, { key: m.id, message: m, inThread: true, onReact, openLink }))),
    h(Composer, { placeholder: 'Reply in the thread', onSend, tools: TOOLS, narrow }));
}

export function ChatDesign() {
  const width = useWidth();
  const narrow = width < NARROW;
  const [current, setCurrent] = useState('design');
  const [menu, setMenu] = useState(false);
  const [thread, setThread] = useState(null);
  const [rooms, setRooms] = useState(MESSAGES);
  const [unread, setUnread] = useState(() => Object.fromEntries([...ROOMS, ...DIRECT].map((r) => [r.id, r.id === 'design' ? 0 : r.unread ?? 0])));
  const [joined, setJoined] = useState(false);
  const openLink = (url) => Promise.resolve(getApi().ui.openExternalUrl(url)).catch(() => {});
  const room = ROOMS.find((r) => r.id === current);
  const direct = DIRECT.find((d) => d.id === current);
  const items = rooms[current] ?? [];
  const root = items.find((m) => m.id === thread);
  const update = (change) => setRooms((all) => ({ ...all, [current]: change(all[current] ?? []) }));
  const open = (id) => { setCurrent(id); setThread(null); setMenu(false); setUnread((u) => ({ ...u, [id]: 0 })); };
  const now = () => new Date().toTimeString().slice(0, 5);
  const send = (body) => update((list) => [...list, { id: `new-${list.length}`, day: 'Today', who: 'you', time: now(), body }]);
  const reply = (body) => update((list) => list.map((m) => {
    if (m.id !== thread) return m;
    const replies = [...(m.thread?.replies ?? []), { id: `reply-${m.thread?.replies.length ?? 0}`, who: 'you', time: now(), body }];
    return { ...m, thread: { replies, count: replies.length, last: 'just now', people: [...new Set([...(m.thread?.people ?? []), 'you'])] } };
  }));
  const react = (id, emoji) => update((list) => list.map((m) => {
    if (m.id !== id) return m;
    const all = m.reactions ?? [];
    const found = all.find((r) => r.emoji === emoji);
    const next = !found ? [...all, { emoji, count: 1, mine: true }]
      : all.map((r) => (r === found ? { ...r, mine: !r.mine, count: r.count + (r.mine ? -1 : 1) } : r)).filter((r) => r.count > 0);
    return { ...m, reactions: next };
  }));

  const title = room ? room.name : directName(direct);
  const conversation = h('section', { 'aria-label': title, style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' } },
    h(RoomHeader, { narrow, onMenu: () => setMenu(true), title, topic: room?.topic, icon: room?.private ? 'lock' : 'hash',
      lead: room ? undefined : h(Face, { person: PEOPLE[direct.people[0]], size: 'sm', presence: direct.people.length === 1 }) },
    h(ToolbarButton, { icon: 'phone', label: 'Call', compact: true }),
    narrow ? null : h(ToolbarButton, { icon: 'search', label: 'Search', compact: true }),
    narrow ? null : h(ToolbarButton, { icon: 'pin', label: 'Pinned messages', compact: true }),
    room && !narrow ? h(ToolbarButton, { icon: 'users', label: String(room.members) }) : null,
    h(ToolbarButton, { icon: 'dots', label: 'More', compact: true })),
    room?.call ? h(InfoBar, { tone: 'success', icon: 'phone-call', compact: true, title: joined ? 'You are in the call' : `Call in progress · ${names(room.call)}` },
      h(BarButton, { icon: joined ? 'phone-off' : 'phone', onClick: () => setJoined(!joined) }, joined ? 'Leave' : 'Join')) : null,
    items.length ? h(Timeline, { key: current, items, narrow, onReact: react, onThread: setThread, openLink })
      : h('div', { style: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' } }, h(EmptyState, { icon: 'messages', title: 'No messages yet', description: 'Write the first one below.' })),
    h(Composer, { key: `box-${current}`, placeholder: `Message ${room ? `#${title}` : title}`, onSend: send, tools: TOOLS, narrow }));

  const panel = root ? h(Thread, { root, narrow: width < 1100, close: () => setThread(null), onReact: react, onSend: reply, openLink }) : null;
  const onMenu = h(SampleMenu, { narrow, current, unread, open, close: () => setMenu(false) });
  return h('div', { 'data-testid': 'chat-design', style: { display: 'flex', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)', fontSize: 14 } },
    h(MessageStyles),
    narrow ? (menu ? onMenu : panel ?? conversation) : [
      h('div', { key: 'menu', style: { display: 'flex' } }, onMenu),
      // On medium screens the thread takes the conversation's place.
      width < 1100 && panel ? null : h('div', { key: 'room', style: { display: 'flex', flex: 1, minWidth: 0 } }, conversation),
      panel ? h('div', { key: 'thread', style: { display: 'flex', flex: width < 1100 ? 1 : 'none', minWidth: 0 } }, panel) : null,
    ]);
}
