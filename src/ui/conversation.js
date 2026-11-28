// A room or direct message (SPEC 7.1): its timeline, who is typing and the message box.
// The caller keys it by room, so each conversation starts afresh.
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { Button, EmptyState, InfoBar, LinkButton, Loading } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { pendingEvents } from '../lib/outbox.js';
import { beforeWindow, clockLabel, dayLabel, latestMessageId, rows, systemText } from '../lib/timeline.js';
import { throttled, typingText } from '../lib/typing.js';
import * as view from '../lib/view.js';
import { Composer } from './composer.js';
import { Message } from './message.js';
import { Rule, gutter, muted } from './parts.js';
import { Scroller } from './scroller.js';
import { useReactive, useSubscription, useVisible } from './hooks.js';

const NEW_PAGES = 4;                                      // read back this far for the first unread

const middle = (child) => h('div', { style: { flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' } }, child);
const may = (viewerState, permission) => !!viewerState?.permissions?.some((p) => p.permission === permission && p.granted);

/** The room's timeline as plain values, live. */
function useTimeline(server, roomId) {
  const store = useMemo(() => server.rooms.messages(roomId), [server, roomId]);
  const data = useReactive(() => {
    const events = store.events;
    const users = server.projection.users;
    // Names and presence as they are now, for everyone in the window.
    const people = new Map();
    for (const e of events) {
      for (const id of [e.actorId, ...(e.event?.threadParticipants ?? []).map((u) => u.id)]) {
        if (id && !people.has(id)) people.set(id, users.get(id)?.user);
      }
    }
    return {
      events, people, loading: store.isInitialLoading, reachedStart: store.hasReachedStart, loadingOlder: store.isLoadingMore,
      error: store.loadError, status: server.connection.status,
      viewer: server.projection.rooms.get(roomId)?.viewerState,
      summary: server.roomList.rooms.find((r) => r.id === roomId),
    };
  }, [store]);
  return { store, data };
}

export function Conversation({ server, services, roomId, name, direct, unread, narrow }) {
  const { store, data } = useTimeline(server, roomId);
  const visible = useVisible();
  const [bottom, setBottom] = useState(true);
  const [newAfter, setNewAfter] = useState(null);
  const pending = useSubscription(services.outbox, () => services.outbox.all());
  const addresses = useSubscription(services.people, () => services.people.addresses);
  const wasUnread = useRef(unread);
  const marked = useRef(null);
  const latest = data ? latestMessageId(data.events) : null;

  // Reading: the newest message in view, in a window someone can see.
  useEffect(() => {
    if (!latest || !bottom || !visible || marked.current === latest) return;
    const first = marked.current === null;
    marked.current = latest;
    services.readState.markRoomAsRead({ roomId, upToEventId: latest })
      .then((r) => { if (first && wasUnread.current && r.previousLastReadAt) setNewAfter(r.previousLastReadAt); })
      .catch(() => { marked.current = null; });
  }, [latest, bottom, visible]);

  // With more unread than the window holds, read back to where the new ones start.
  const behind = !!data && !data.reachedStart && beforeWindow(newAfter, data.events);
  const readBack = useRef(0);
  useEffect(() => {
    if (!behind || data.loadingOlder || data.error || readBack.current >= NEW_PAGES) return;
    readBack.current += 1;
    store.loadMore().catch(() => {});
  }, [behind, data?.loadingOlder, data?.events.length]);

  // A read that failed while the server was away: once more when the connection is back.
  const tried = useRef(false);
  useEffect(() => {
    if (data?.status !== 'connected') { tried.current = false; return; }
    if (data.error && !tried.current) { tried.current = true; store.jumpToLatest().catch(() => {}); }
  }, [data?.status, data?.error]);

  const typing = useMemo(() => throttled(() => server.refreshTyping({ roomId })), [server, roomId]);
  const openLink = useMemo(() => (url) => Promise.resolve(getApi().ui.openExternalUrl(url)).catch(() => {}), []);

  if (!data) return middle(h(Loading, { label: 'Opening the conversation' }));

  const who = (id, actor) => {
    // One's own first message is on its way before the window knows its writer.
    const now = data.people.get(id) ?? server.projection.users.get(id)?.user ?? (id === server.viewerId ? server.viewerUser : undefined);
    return view.person(id, now ? { ...actor, ...now, deleted: actor?.deleted } : actor, { addresses, presence: server.presence.get(id) });
  };
  const onTheirWay = pendingEvents(pending, { roomId, viewerId: server.viewerId });
  const events = [...data.events, ...onTheirWay];
  const looking = behind && !data.error && (readBack.current < NEW_PAGES || data.loadingOlder);
  const items = rows(events, { viewerId: server.viewerId, login: server.viewerUser?.login, newAfter: looking ? null : newAfter, membership: data.summary?.showMembershipEvents !== false });
  const find = (id) => data.events.find((e) => e.id === id);

  const draw = (row) => {
    if (row.type === 'day') return h(Rule, { key: row.key }, dayLabel(row.at));
    if (row.type === 'new') return h('div', { key: row.key, 'data-new': true }, h(Rule, { tone: 'new' }, 'New'));
    if (row.type === 'system') {
      return h('div', { key: row.key, 'data-system': row.kind, style: { display: 'flex', gap: 12, padding: '4px 16px', fontSize: 13, color: muted } },
        h('span', { style: { ...gutter, lineHeight: '20px' } }, clockLabel(row.at)),
        h('span', null, systemText(row.kind, who(row.actorId, row.event.actor).name)));
    }
    const message = view.message(row, { who, find });
    const state = row.event.pending;
    if (state) {
      message.pending = { ...state, ...(state.state === 'failed' ? {
        onRetry: state.final ? undefined : () => services.outbox.retry(message.id),
        onDiscard: () => services.outbox.discard(message.id) } : {}) };
    }
    return h(Message, { key: row.key, message, grouped: row.grouped, openLink });
  };

  // Reads the latest window afresh, whatever left it behind.
  const again = () => store.jumpToLatest().catch(() => {});
  let body;
  // Messages on their way are shown whatever happened to the others.
  if (!items.length) {
    body = data.error
      ? middle(h(EmptyState, { icon: 'alert-triangle', title: 'The messages couldn’t be read', actions: h(Button, { icon: 'refresh', onClick: again }, 'Retry') }))
      : data.loading ? middle(h(Loading, { label: 'Reading messages' }))
        : middle(h(EmptyState, { icon: 'messages', title: 'No messages yet', description: 'Write the first one below.' }));
  } else {
    const last = items.at(-1);
    body = h(Scroller, {
      first: items[1]?.key ?? items[0].key, last: last.key, mine: !!last.event?.pending,
      hasOlder: !data.reachedStart && !data.error, loadingOlder: data.loadingOlder, onOlder: () => store.loadMore().catch(() => {}),
      onBottom: setBottom,
    }, items.map(draw));
  }

  const canPost = !data.viewer || may(data.viewer, 'message.post');
  const send = (text) => {
    typing.reset();
    void services.outbox.send({ roomId, body: text });
  };
  return h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
    data.error && items.length ? h(InfoBar, { tone: 'warning', icon: 'alert-triangle', compact: true, title: 'Messages couldn’t be read.' },
      h(LinkButton, { icon: 'refresh', onClick: again }, 'Retry')) : null,
    body,
    h(Typing, { services, server, roomId, who }),
    canPost
      ? h(Composer, { placeholder: `Message ${direct ? name : `#${name}`}`, onSend: send, onTyping: typing, drafts: services.drafts, draftKey: roomId, narrow })
      : h('div', { 'data-testid': 'read-only', style: { flex: 'none', margin: narrow ? '0 8px 8px' : '0 16px 16px', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--color-border)', color: muted, fontSize: 13 } }, 'Only some people can write here.'));
}

/** "Bob is typing…", in a line that is always there, so nothing jumps. */
function Typing({ services, server, roomId, who }) {
  const [, tick] = useState(0);
  const ids = useSubscription(services.typed, () => services.typing.list(roomId).join(' '));
  useEffect(() => {
    if (!ids) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [ids]);
  const names = services.typing.list(roomId).map((id) => who(id, server.projection.users.get(id)?.user).name);
  return h('div', { 'data-testid': 'typing', 'aria-live': 'polite', style: { flex: 'none', height: 18, padding: '0 20px', fontSize: 12, color: muted, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' } }, typingText(names));
}
