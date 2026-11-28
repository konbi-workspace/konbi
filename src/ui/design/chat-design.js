// The Chat screen as proposed, on made-up content (sample.js): menu, conversation,
// thread and message box in Bulwark's design (SPEC 7.1). Nothing is read or sent.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { BarButton, Button, EmptyState, FileIcon, Icon, InfoBar, SearchInput, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { getApi } from '../../lib/host.js';
import { renderMessage } from '../../lib/markdown.js';
import { DIRECT, MESSAGES, PEOPLE, ROOMS } from './sample.js';
import { Avatar, Group, NavRow, Rule, line, mix, muted, plainButton } from './parts.js';

const NARROW = 760;
const side = 'var(--color-secondary, var(--color-background))';
const header = { display: 'flex', alignItems: 'center', gap: 6, height: 56, flex: 'none', boxSizing: 'border-box', padding: '0 10px 0 16px', borderBottom: line };

function useWidth() {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setWidth(window.innerWidth);
    window.addEventListener('resize', on); on();
    return () => window.removeEventListener('resize', on);
  }, []);
  return width;
}

const names = (people) => people.map((p) => (p === 'you' ? 'Notes to self' : PEOPLE[p].name.split(' ')[0])).join(', ');
const directName = (d) => (d.people.length === 1 && d.people[0] !== 'you' ? PEOPLE[d.people[0]].name : names(d.people));

function Menu({ narrow, current, unread, open, close }) {
  const [query, setQuery] = useState('');
  const match = (text) => text.toLowerCase().includes(query.trim().toLowerCase());
  return h('nav', { 'aria-label': 'Chat', style: { width: narrow ? '100%' : 256, flex: narrow ? 1 : '0 0 256px', display: 'flex', flexDirection: 'column', background: side, borderInlineEnd: narrow ? 0 : line, minWidth: 0 } },
    h('div', { style: { ...header, padding: '0 8px 0 14px', fontWeight: 600, fontSize: 15 } },
      narrow ? h(ToolbarButton, { icon: 'x', label: 'Close', compact: true, onClick: close }) : null,
      h('span', { style: { flex: 1 } }, 'Chat'),
      h(ToolbarButton, { icon: 'edit', label: 'New message', compact: true })),
    h('div', { style: { padding: '10px 10px 0' } }, h(SearchInput, { value: query, onChange: setQuery, placeholder: 'Jump to…', label: 'Jump to a room or person', className: 'w-full' })),
    h('div', { style: { flex: 1, overflowY: 'auto', padding: '6px 0' } },
      h(NavRow, { icon: 'bell', label: 'Notifications', count: 1 }),
      h(NavRow, { icon: 'messages', label: 'Threads' }),
      h(Group, { label: 'Rooms', action: h(ToolbarButton, { icon: 'plus', label: 'Add a room', compact: true }) },
        ROOMS.filter((r) => match(r.name)).map((r) => h(NavRow, { key: r.id, icon: r.private ? 'lock' : 'hash', label: r.name, active: current === r.id, unread: unread[r.id] > 0, count: unread[r.id], onClick: () => open(r.id) }))),
      h(Group, { label: 'Direct messages', action: h(ToolbarButton, { icon: 'plus', label: 'New direct message', compact: true }) },
        DIRECT.filter((d) => match(directName(d))).map((d) => h(NavRow, { key: d.id, label: directName(d), active: current === d.id, unread: unread[d.id] > 0, count: unread[d.id], onClick: () => open(d.id),
          lead: h(Avatar, { person: PEOPLE[d.people[0]], size: 20, presence: d.people.length === 1, ring: side }) })))),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderTop: line, fontSize: 13 } },
      h(Avatar, { person: { ...PEOPLE.you, presence: 'online' }, size: 28, presence: true, ring: side }),
      h('span', { style: { flex: 1, minWidth: 0 } }, h('div', { style: { fontWeight: 500 } }, 'You'), h('div', { style: { color: muted, fontSize: 12 } }, 'Sample content')),
      h(ToolbarButton, { icon: 'settings', label: 'Chat settings', compact: true })));
}

function Reactions({ reactions, toggle }) {
  const pill = (on) => ({ ...plainButton, display: 'inline-flex', alignItems: 'center', gap: 5, height: 26, padding: '0 9px', borderRadius: 13, fontSize: 13,
    border: `1px solid ${on ? 'var(--color-primary)' : 'var(--color-border)'}`, background: on ? mix('--color-primary', 10) : 'transparent' });
  return h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 } },
    reactions.map((r) => h('button', { key: r.emoji, type: 'button', 'aria-pressed': !!r.mine, onClick: () => toggle(r.emoji), style: pill(r.mine) }, r.emoji, h('span', null, r.count))),
    h('button', { type: 'button', 'aria-label': 'Add a reaction', style: pill(false) }, h(Icon, { name: 'mood-plus', size: 'sm' })));
}

function Attachment({ message }) {
  if (message.image) return h('img', { src: message.image.src, alt: message.image.name, style: { display: 'block', marginTop: 8, width: '100%', maxWidth: 380, borderRadius: 8, border: line } });
  if (!message.file) return null;
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, maxWidth: 380, padding: '8px 8px 8px 12px', border: line, borderRadius: 8 } },
    h(FileIcon, { name: message.file.name, size: 'md' }),
    h('span', { style: { flex: 1, minWidth: 0 } },
      h('div', { style: { fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, message.file.name),
      h('div', { style: { fontSize: 12, color: muted } }, message.file.size)),
    h(ToolbarButton, { icon: 'folder-plus', label: 'Save to Drive', compact: true }),
    h(ToolbarButton, { icon: 'download', label: 'Download', compact: true }));
}

// A mouse shows a message's actions by pointing at it; a finger by tapping it.
const canHover = () => window.matchMedia?.('(hover: hover)').matches ?? true;

function Message({ message, grouped, onReact, onThread, openLink, inThread }) {
  const [over, setOver] = useState(false);
  const pointer = canHover();
  const person = PEOPLE[message.who];
  const background = message.mention ? mix('--color-warning', over ? 16 : 11) : over ? mix('--color-muted', 45) : 'transparent';
  return h('article', {
    ...(pointer ? { onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false) } : { onClick: (e) => { if (!e.target.closest('button, a')) setOver(!over); } }),
    style: { position: 'relative', display: 'flex', gap: 12, padding: grouped ? '2px 16px' : '8px 16px 4px', background, borderInlineStart: `2px solid ${message.mention ? 'var(--color-warning)' : 'transparent'}` },
  },
  grouped ? h('span', { style: { width: 32, flex: 'none', fontSize: 11, lineHeight: '24px', color: muted, textAlign: 'center', visibility: over ? 'visible' : 'hidden' } }, message.time)
    : h(Avatar, { person, size: 32 }),
  h('div', { style: { flex: 1, minWidth: 0 } },
    grouped ? null : h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8 } },
      h('span', { style: { fontWeight: 600 } }, person.name), h('time', { style: { fontSize: 12, color: muted } }, message.time)),
    h('div', { className: 'chat-body', style: { lineHeight: 1.5, overflowWrap: 'anywhere' } }, renderMessage(message.body, { openLink })),
    h(Attachment, { message }),
    message.reactions?.length ? h(Reactions, { reactions: message.reactions, toggle: (emoji) => onReact(message.id, emoji) }) : null,
    message.thread && !inThread ? h('button', { type: 'button', onClick: () => onThread(message.id), style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: 13 } },
      h('span', { style: { display: 'flex', gap: 2 } }, message.thread.people.map((p) => h(Avatar, { key: p, person: PEOPLE[p], size: 20 }))),
      h('span', { style: { color: 'var(--color-primary)', fontWeight: 500 } }, `${message.thread.count} replies`),
      h('span', { style: { color: muted } }, `Last ${message.thread.last}`)) : null),
  over && !inThread ? h('div', { role: 'toolbar', 'aria-label': 'Message actions', style: { position: 'absolute', top: -14, insetInlineEnd: 16, display: 'flex', padding: 2, borderRadius: 8, border: line, background: 'var(--color-background)', boxShadow: '0 2px 8px rgb(0 0 0 / 0.12)', zIndex: 1 } },
    h(ToolbarButton, { icon: 'mood-plus', label: 'React', compact: true, onClick: () => onReact(message.id, '👍') }),
    h(ToolbarButton, { icon: 'arrow-back-up', label: 'Reply', compact: true }),
    h(ToolbarButton, { icon: 'message-circle', label: 'Reply in a thread', compact: true, onClick: () => onThread(message.id) }),
    h(ToolbarButton, { icon: 'dots', label: 'More', compact: true })) : null);
}

function Composer({ placeholder, onSend, narrow }) {
  const [text, setText] = useState('');
  const [focus, setFocus] = useState(false);
  const send = () => { if (text.trim()) { onSend(text.trim()); setText(''); } };
  return h('div', { style: { margin: narrow ? '0 8px 8px' : '0 16px 16px', border: `1px solid ${focus ? 'var(--color-primary)' : 'var(--color-border)'}`, boxShadow: focus ? `0 0 0 2px ${mix('--color-primary', 20)}` : 'none', borderRadius: 8, background: 'var(--color-background)' } },
    h('textarea', { value: text, rows: Math.min(8, Math.max(1, text.split('\n').length)), placeholder, 'aria-label': placeholder, onFocus: () => setFocus(true), onBlur: () => setFocus(false), onChange: (e) => setText(e.target.value),
      onKeyDown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !narrow) { e.preventDefault(); send(); } },
      style: { display: 'block', width: '100%', boxSizing: 'border-box', resize: 'none', border: 0, outline: 'none', background: 'transparent', color: 'inherit', font: 'inherit', padding: '10px 12px 4px', lineHeight: 1.5 } }),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 2, padding: '4px 6px 6px' } },
      h(ToolbarButton, { icon: 'paperclip', label: 'Attach a file', compact: true }),
      h(ToolbarButton, { icon: 'folder', label: 'Share from Drive', compact: true }),
      h(ToolbarButton, { icon: 'mood-smile', label: 'Emoji', compact: true }),
      h(ToolbarButton, { icon: 'at', label: 'Mention someone', compact: true }),
      h(ToolbarButton, { icon: 'typography', label: 'Formatting', compact: true }),
      h(ToolbarSpacer),
      h(Button, { size: 'sm', icon: 'send', disabled: !text.trim(), onClick: send }, 'Send')));
}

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
    out.push(h(Message, { key: m.id, message: m, grouped, ...rest }));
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
      h(Message, { message: root, inThread: true, onReact, openLink }),
      h(Rule, null, `${root.thread?.replies.length ?? 0} replies`),
      (root.thread?.replies ?? []).map((m) => h(Message, { key: m.id, message: m, inThread: true, onReact, openLink }))),
    h(Composer, { placeholder: 'Reply in the thread', onSend, narrow }));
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
    h('header', { style: { ...header, paddingInlineStart: narrow ? 8 : 16 } },
      narrow ? h(ToolbarButton, { icon: 'menu-2', label: 'Menu', compact: true, onClick: () => setMenu(true) }) : null,
      room ? h('span', { style: { display: 'flex', color: muted } }, h(Icon, { name: room.private ? 'lock' : 'hash' })) : h(Avatar, { person: PEOPLE[direct.people[0]], size: 28, presence: direct.people.length === 1 }),
      h('h1', { style: { margin: 0, fontSize: 16, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, title),
      room?.topic && !narrow ? h('span', { style: { color: muted, fontSize: 13, paddingInlineStart: 10, marginInlineStart: 4, borderInlineStart: line, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } }, room.topic) : null,
      h(ToolbarSpacer),
      h(ToolbarButton, { icon: 'phone', label: 'Call', compact: true }),
      narrow ? null : h(ToolbarButton, { icon: 'search', label: 'Search', compact: true }),
      narrow ? null : h(ToolbarButton, { icon: 'pin', label: 'Pinned messages', compact: true }),
      room && !narrow ? h(ToolbarButton, { icon: 'users', label: String(room.members) }) : null,
      h(ToolbarButton, { icon: 'dots', label: 'More', compact: true })),
    room?.call ? h(InfoBar, { tone: 'success', icon: 'phone-call', compact: true, title: joined ? 'You are in the call' : `Call in progress · ${names(room.call)}` },
      h(BarButton, { icon: joined ? 'phone-off' : 'phone', onClick: () => setJoined(!joined) }, joined ? 'Leave' : 'Join')) : null,
    items.length ? h(Timeline, { key: current, items, narrow, onReact: react, onThread: setThread, openLink })
      : h('div', { style: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' } }, h(EmptyState, { icon: 'messages', title: 'No messages yet', description: 'Write the first one below.' })),
    h(Composer, { key: `box-${current}`, placeholder: `Message ${room ? `#${title}` : title}`, onSend: send, narrow }));

  const panel = root ? h(Thread, { root, narrow: width < 1100, close: () => setThread(null), onReact: react, onSend: reply, openLink }) : null;
  const onMenu = h(Menu, { narrow, current, unread, open, close: () => setMenu(false) });
  return h('div', { 'data-testid': 'chat-design', style: { display: 'flex', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)', fontSize: 14 } },
    h('style', null, `.chat-body p{margin:0!important}.chat-body ol,.chat-body ul{margin:4px 0;padding-inline-start:22px}
.chat-body pre{margin:6px 0;padding:10px 12px;border-radius:8px;background:${mix('--color-muted', 70)};overflow-x:auto;font-size:13px}
.chat-body code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace}.chat-body :not(pre)>code{padding:1px 5px;border-radius:4px;background:${mix('--color-muted', 80)};font-size:13px}.chat-body a{color:var(--color-primary)}
.chat-body table{border-collapse:collapse;margin:6px 0}.chat-body .hljs-keyword,.chat-body .hljs-selector-class{color:var(--color-primary)}
.chat-body .hljs-number,.chat-body .hljs-string{color:var(--color-success)}.chat-body .hljs-comment{color:var(--color-muted-foreground)}`),
    narrow ? (menu ? onMenu : panel ?? conversation) : [
      h('div', { key: 'menu', style: { display: 'flex' } }, onMenu),
      // On medium screens the thread takes the conversation's place.
      width < 1100 && panel ? null : h('div', { key: 'room', style: { display: 'flex', flex: 1, minWidth: 0 } }, conversation),
      panel ? h('div', { key: 'thread', style: { display: 'flex', flex: width < 1100 ? 1 : 'none', minWidth: 0 } }, panel) : null,
    ]);
}
