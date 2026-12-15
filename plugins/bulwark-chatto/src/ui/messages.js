// The messages of a room or of one thread (SPEC 7.1): the live timeline, reading, what
// can be done with a message, and who is typing.
import { hasMemos, memosApi } from '../lib/memos.js';
import { fromMessage } from '../lib/memo-text.js';
import { dateTimeLabel } from '../lib/timeline.js';
import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, EmptyState, InfoBar, LinkButton, Loading } from '@plugin-host/ui';
import { actionsFor, references } from '../lib/actions.js';
import { kindOf } from '../lib/files.js';
import { DM } from '../lib/rooms.js';
import { getApi } from '../lib/host.js';
import { pendingEvents } from '../lib/outbox.js';
import { beforeWindow, clockLabel, dayLabel, latestMessageId, rows, systemText } from '../lib/timeline.js';
import { typingText } from '../lib/typing.js';
import * as view from '../lib/view.js';
import { Attachments, LinkCard, Sending } from './attachments.js';
import { Composer } from './composer.js';
import { useReactive, useSubscription, useVisible } from './hooks.js';
import { useSuggest } from './message-box.js';
import { Message } from './message.js';
import { usePlaces } from './places.js';
import { Rule, Welcome, muted, plainButton } from './parts.js';
import { pill } from './parts.js';
import { EmojiPicker } from './pickers.js';
import { Menu } from './popover.js';
import { useRoom, useWho } from './room.js';
import { Scroller } from './scroller.js';
import { Viewer } from './viewer.js';
import { tr } from '../lib/i18n.js';
import { followLink } from '../lib/meetings.js';

const NEW_PAGES = 4;                                      // read back this far for the first unread
const FLASH_MS = 2000;

const middle = (child) => h('div', { style: { flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' } }, child);

/** The timeline as plain values, live. */
function useTimeline(server, roomId, threadId) {
  const store = useMemo(() => (threadId ? server.rooms.thread(roomId, threadId) : server.rooms.messages(roomId)), [server, roomId, threadId]);
  const data = useReactive(() => {
    const events = store.events;
    const users = server.projection.users;
    // Names and presence as they are now, for everyone in the window.
    const people = new Map();
    const logins = new Set(['all', 'here', server.viewerUser?.login]);
    for (const e of events) {
      for (const u of [e.actor, ...(e.event?.threadParticipants ?? [])]) if (u?.login) logins.add(u.login);
      for (const id of [e.actorId, ...(e.event?.threadParticipants ?? []).map((u) => u.id)]) {
        if (id && !people.has(id)) people.set(id, users.get(id)?.user);
      }
    }
    for (const entry of users.values?.() ?? []) if (entry?.user?.login) logins.add(entry.user.login);
    return {
      events, people, names: [...logins].filter(Boolean).map((l) => l.toLowerCase()).sort().join(' '),
      loading: store.isInitialLoading, reachedStart: store.hasReachedStart, loadingOlder: store.isLoadingMore,
      error: store.loadError, status: server.connection.status,
    };
  }, [store]);
  return { store, data };
}

/**
 *   threadId       the thread's first message; without it, the room's timeline
 *   unread         whether there was something new when it was opened
 *   onReply        answer a message: ({ id, name, text })
 *   onOpenThread   (id of the first message); rooms only
 *   at             a message to show, from the address
 */
export function Messages({ server, services, roomId, name, about, threadId, unread, narrow, at, onReply, onOpenThread, onPerson, empty }) {
  const direct = server.projection.rooms.get(roomId)?.room?.kind === DM;
  const { store, data } = useTimeline(server, roomId, threadId);
  const room = useRoom(server, roomId);
  const who = useWho(server, services);
  const suggest = useSuggest(server, roomId, who);
  const visible = useVisible();
  const pending = useSubscription(services.outbox, () => services.outbox.all());
  const [bottom, setBottom] = useState(true);
  const [newAfter, setNewAfter] = useState(null);
  const [historical, setHistorical] = useState(false);    // a window around an older message
  const [memos, setMemos] = useState(false);
  useEffect(() => { hasMemos(getApi()).then(setMemos); }, []);
  const [target, setTarget] = useState(null);             // { id, n }
  const [flash, setFlash] = useState(null);
  const [editing, setEditing] = useState(null);           // { key, id, body }
  const [open, setOpen] = useState(null);                 // { kind: 'react' | 'more', anchor, ... }
  const [viewing, setViewing] = useState(null);           // { event, file }: ids of a picture shown large
  const wasUnread = useRef(unread);
  const marked = useRef(null);
  if (marked.current === null) wasUnread.current = unread;  // as it was before reading
  const latest = data ? latestMessageId(data.events) : null;
  const close = useCallback(() => setOpen(null), []);
  const closeViewer = useCallback(() => setViewing(null), []);
  const goViewer = useCallback((file) => setViewing((v) => v && { ...v, file: file.id }), []);

  // Reading: the newest message in view, in a window someone can see.
  useEffect(() => {
    if (!latest || !bottom || !visible || historical || marked.current === latest) return;
    const first = marked.current === null;
    marked.current = latest;
    const read = threadId ? services.readState.markThreadAsRead({ roomId, threadRootEventId: threadId, upToEventId: latest })
      : services.readState.markRoomAsRead({ roomId, upToEventId: latest });
    read.then((r) => { if (first && wasUnread.current && r?.previousLastReadAt) setNewAfter(r.previousLastReadAt); })
      .catch(() => { marked.current = null; });
  }, [latest, bottom, visible, historical]);

  // With more unread than the window holds, read back to where the new ones start.
  const behind = !!data && !data.reachedStart && beforeWindow(newAfter, data.events);
  const readBack = useRef(0);
  useEffect(() => {
    if (!behind || data.loadingOlder || data.error || readBack.current >= NEW_PAGES) return;
    readBack.current += 1;
    store.loadMore().catch(() => {});
  }, [behind, data?.loadingOlder, data?.events.length]);

  // Reads the latest window afresh, whatever left it behind.
  const present = useCallback(() => { setHistorical(false); setTarget(null); return store.jumpToLatest().catch(() => {}); }, [store]);

  // A read that failed while the server was away: once more when the connection is back.
  const tried = useRef(false);
  useEffect(() => {
    if (data?.status !== 'connected') { tried.current = false; return; }
    if (data.error && !tried.current) { tried.current = true; present(); }
  }, [data?.status, data?.error]);

  const onTheirWay = pendingEvents(pending, { roomId, threadRootEventId: threadId ?? null, viewerId: server.viewerId });
  // Writing while looking at older messages brings the present back.
  const sending = useRef(onTheirWay.length);
  useEffect(() => {
    if (onTheirWay.length > sending.current && historical) present();
    sending.current = onTheirWay.length;
  }, [onTheirWay.length]);

  useEffect(() => {
    if (!flash) return undefined;
    const timer = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  const openLink = useMemo(() => (url) => followLink(getApi(), url).catch(() => {}), []);
  const isName = useMemo(() => { const names = new Set((data?.names ?? '').split(' ')); return (name) => names.has(name.toLowerCase()); }, [data?.names]);

  const find = (id) => data?.events.find((e) => e.id === id);
  const jump = async (id) => {
    if (!find(id)) {
      const result = await Promise.resolve(store.jumpToMessage?.(id)).catch(() => null);
      if (!result || result.status === 'missing') { getApi().toast.info(tr('That message isn’t there any more.')); return; }
      if (result.hasNewer) setHistorical(true);
    }
    setTarget({ id, n: Date.now() });
    setFlash(id);
    services.seen.shown(id);                              // a notification about it is read now
  };
  const entity = usePlaces({ server, services, who, roomId, threadId, jump, find });
  // The message the address names, once the timeline has been read.
  const shown = useRef(null);
  const read = !!data && !data.loading && data.events.length > 0;
  const jumper = useRef(jump);
  jumper.current = jump;
  useEffect(() => services.jumps.subscribe((to) => { if (to?.roomId === roomId && (to.threadId ?? null) === (threadId ?? null)) jumper.current(to.id); }), [roomId, threadId]);
  useEffect(() => {
    if (!at || !read || shown.current === at) return;
    shown.current = at;
    jump(at);
  }, [at, read]);

  if (!data || !room) return middle(h(Loading, { label: threadId ? tr('Opening the thread') : tr('Opening the conversation') }));

  const events = historical ? data.events : [...data.events, ...onTheirWay];
  const looking = behind && !data.error && (readBack.current < NEW_PAGES || data.loadingOlder);
  const items = rows(events, { viewerId: server.viewerId, login: server.viewerUser?.login, newAfter: looking ? null : newAfter, thread: threadId ?? null, membership: room.membership });
  const failed = (text) => () => getApi().toast.error(text);
  const react = (messageEventId, emoji, mine) => {
    const change = store.beginOptimisticReaction({ messageEventId, emoji, action: mine ? 'remove' : 'add' });
    const call = mine ? services.reactions.removeReaction : services.reactions.addReaction;
    call({ roomId, messageEventId, emoji })
      .then((r) => change.applyServerReaction(r.reaction))
      .catch(() => { change.rollback(); failed(tr('The reaction couldn’t be saved.'))(); });
  };
  const remove = async (eventId) => {
    const sure = await getApi().ui.confirm({ title: tr('Delete this message?'), message: tr('It disappears for everyone. This can’t be undone.'), confirmLabel: tr('Delete'), danger: true });
    if (sure) services.messages.deleteMessage(roomId, eventId).catch(failed(tr('The message couldn’t be deleted.')));
  };
  const save = (body) => services.messages.updateMessage({ roomId, eventId: editing.id, body })
    .then(() => setEditing(null))
    .catch((error) => { failed(tr('The change couldn’t be saved.'))(); throw error; });

  const keep = (row, message) => memosApi(getApi())
    .create(fromMessage({ body: message.body, author: message.person.name, place: direct ? name : `#${name}`, when: dateTimeLabel(row.at) }))
    .then(() => getApi().toast.success(tr('Kept in your memos.'))).catch(failed(tr('The memo couldn’t be saved.')));

  const allowed = (event) => actionsFor(event, { viewerId: server.viewerId, may: room.may, editWindowSeconds: server.serverInfo.messageEditWindowSeconds, threading: room.threading, inThread: !!threadId });
  const download = async (file) => {
    try {
      const body = await services.original(roomId, file);
      await getApi().ui.downloadFile({ content: new Uint8Array(body), filename: file.filename, contentType: file.contentType });
    } catch (error) {
      // Bulwark refuses some kinds (pages, programs) and names itself in the reason.
      failed(String(error?.message).includes('ui.downloadFile') ? tr('Bulwark doesn’t let {0} be downloaded from Chat.', file.filename) : tr('{0} couldn’t be downloaded.', file.filename))();
    }
  };
  const preview = async (file) => {
    try {
      const body = await services.original(roomId, file);
      await getApi().ui.openFile({ content: new Uint8Array(body), filename: file.filename, contentType: 'application/pdf' });
    } catch { failed(tr('{0} couldn’t be opened.', file.filename))(); }
  };
  const removeFile = async (event, file) => {
    const sure = await getApi().ui.confirm({ title: tr('Remove {0}?', file.filename), message: tr('It disappears for everyone. This can’t be undone.'), confirmLabel: tr('Remove'), danger: true });
    if (sure) services.messages.deleteAttachment(roomId, references(event).editId, file.id).then(closeViewer).catch(failed(tr('The file couldn’t be removed.')));
  };
  /** A message's files and the preview of its link. */
  const media = (row, message) => {
    const { event } = row;
    if (event.pending) {
      return [message.files.length ? h(Sending, { key: 'files', files: message.files, progress: event.pending.progress, failed: event.pending.state === 'failed' }) : null,
        message.preview ? h(LinkCard, { key: 'link', preview: message.preview, services }) : null];
    }
    const mine = allowed(event).delete;
    return [
      message.files.length ? h(Attachments, { key: 'files', files: message.files, services, roomId, onDownload: download,
        onView: (file) => setViewing({ event: event.id, file: file.id }),
        actions: (file) => [
          kindOf(file) === 'pdf' ? { icon: 'eye', label: tr('Open {0}', file.filename), onClick: () => preview(file) } : null,
          { icon: 'download', label: tr('Download {0}', file.filename), onClick: () => download(file) },
          mine ? { icon: 'trash', label: tr('Remove {0}', file.filename), onClick: () => removeFile(event, file) } : null,
        ].filter(Boolean) }) : null,
      message.preview ? h(LinkCard, { key: 'link', preview: message.preview, services, openLink,
        onRemove: mine ? () => services.messages.deleteLinkPreview(roomId, references(event).editId, message.preview.url).catch(failed(tr('The preview couldn’t be removed.'))) : undefined }) : null,
    ];
  };

  const actions = (row, message) => {
    const may = allowed(row.event);
    const refs = references(row.event);
    const pins = room.may.pin && !direct && !row.deleted && !row.event.pending ? server.rooms.pins(roomId) : null;
    // A reply shown in the room is pinned as the reply.
    const pinned = pins?.isPinned(refs.editId, row.event.event.pinned);
    const more = [
      pins ? { icon: pinned ? 'pinned-off' : 'pin', label: pinned ? tr('Unpin') : tr('Pin'), onClick: () => (pinned ? pins.remove(refs.editId) : pins.create(refs.editId)).then(() => getApi().toast.success(pinned ? tr('Unpinned.') : tr('Pinned.'))).catch(failed(pinned ? tr('The message couldn’t be unpinned.') : tr('The message couldn’t be pinned.'))) } : null,
      may.edit && row.event.event.body != null ? { icon: 'pencil', label: tr('Edit'), onClick: () => setEditing({ key: row.key, id: refs.editId, body: row.event.event.body }) } : null,
      may.delete ? { icon: 'trash', label: tr('Delete'), danger: true, onClick: () => remove(row.event.id) } : null,
      memos && message.body && !row.deleted && !row.event.pending ? { icon: 'edit', label: tr('Save as memo'), onClick: () => keep(row, message) } : null,
    ].filter(Boolean);
    return [
      may.react ? { icon: 'mood-plus', label: tr('React'), onClick: (e) => setOpen({ kind: 'react', anchor: e.currentTarget, row }) } : null,
      may.reply && onReply ? { icon: 'arrow-back-up', label: tr('Reply'), onClick: () => onReply({ id: row.event.id, name: message.person.name, text: String(message.body ?? '').replace(/\s+/g, ' ').slice(0, 140) || tr('a file') }) } : null,
      may.thread && onOpenThread ? { icon: 'message-circle', label: tr('Reply in a thread'), onClick: () => onOpenThread(refs.threadId) } : null,
      more.length ? { icon: 'dots', label: tr('More'), onClick: (e) => setOpen({ kind: 'more', anchor: e.currentTarget, items: more }) } : null,
    ].filter(Boolean);
  };

  const draw = (row) => {
    if (row.type === 'day') return h(Rule, { key: row.key }, dayLabel(row.at));
    if (row.type === 'new') return h('div', { key: row.key, 'data-new': true }, h(Rule, { tone: 'new' }, tr('New')));
    if (row.type === 'replies') return h(Rule, { key: row.key }, row.count === 1 ? tr('1 reply') : tr('{0} replies', row.count));
    if (row.type === 'system') {
      return h('div', { key: row.key, 'data-system': row.kind, style: { display: 'flex', justifyContent: 'center', padding: '4px 16px', fontSize: 12.5, color: muted } },
        h('span', { title: clockLabel(row.at), style: pill }, systemText(row.kind, who(row.actorId, row.event.actor, data.people.get(row.actorId)).name)));
    }
    const message = view.message(row, { who: (id, actor) => who(id, actor, data.people.get(id)), find });
    // In a thread, its first message needs no link back to the thread, and replies none to it.
    if (threadId) message.thread = null;
    else if (message.thread && onOpenThread) message.thread = { ...message.thread, onOpen: () => onOpenThread(row.event.id) };
    if (threadId && row.event.event.echoOfEventId) message.note = null;
    if (message.note && onOpenThread) message.note = h('button', { type: 'button', onClick: () => onOpenThread(references(row.event).threadId), style: { ...plainButton, color: 'var(--color-primary)' } }, message.note);
    if (message.reply) { const answered = row.event.event.inReplyTo; message.reply.onClick = () => jump(answered); }
    message.media = media(row, message);
    message.mine = row.actorId === server.viewerId;
    const state = row.event.pending;
    if (state) {
      message.pending = { ...state, ...(state.state === 'failed' ? {
        onRetry: state.final ? undefined : () => services.outbox.retry(message.id),
        onDiscard: () => services.outbox.discard(message.id) } : {}) };
    }
    const mayReact = !state && !row.deleted && room.may.react;
    return h(Message, {
      key: row.key, message, grouped: row.grouped, direct, openLink, isName, entity, flash: flash === row.event.id, actions: actions(row, message),
      onToggleReaction: mayReact ? (r) => react(row.event.id, r.name, r.mine) : undefined,
      onAddReaction: mayReact ? (e) => setOpen({ kind: 'react', anchor: e.currentTarget, row }) : undefined,
      onPerson: onPerson && message.person.login ? () => onPerson(row.actorId) : undefined,
      editor: editing?.key === row.key ? h(Composer, { placeholder: tr('Edit the message'), initial: editing.body, submit: { label: tr('Save'), icon: 'check' }, onSend: save, onCancel: () => setEditing(null), pickers: true, suggest, narrow, flush: true, prefs: services.composer }) : null,
    });
  };

  let body;
  // Messages on their way are shown whatever happened to the others.
  if (!items.length) {
    body = data.error
      ? middle(h(EmptyState, { icon: 'alert-triangle', title: tr('The messages couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: present }, tr('Retry')) }))
      : data.loading ? middle(h(Loading, { label: tr('Reading messages') }))
        : name && !threadId ? h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' } }, h(Welcome, { title: name, about, direct }))
          : middle(h(EmptyState, empty ?? { icon: 'messages', title: tr('No messages yet'), description: tr('Write the first one below.') }));
  } else {
    const last = items.at(-1);
    body = h(Scroller, {
      first: items[1]?.key ?? items[0].key, last: last.key, mine: !!last.event?.pending,
      hasOlder: !data.reachedStart && !data.error, loadingOlder: data.loadingOlder, onOlder: () => store.loadMore().catch(() => {}),
      historical, onPresent: present, target, onBottom: setBottom, fromTop: !!threadId,
      // A thread opens with its first message: its time says the day.
    }, data.reachedStart && name && !threadId ? h(Welcome, { key: 'welcome', title: name, about, direct }) : null,
    items.filter((row, i) => !(threadId && i === 0 && row.type === 'day')).map(draw));
  }

  const viewed = viewing ? find(viewing.event) : null;
  const pictures = (viewed?.event.attachments ?? []).filter((f) => ['image', 'video'].includes(kindOf(f)));

  return h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
    pictures.some((f) => f.id === viewing?.file) ? h(Viewer, { files: pictures, at: viewing.file, services, roomId, onGo: goViewer, onClose: closeViewer, onDownload: download,
      onRemove: allowed(viewed).delete ? (file) => removeFile(viewed, file) : undefined }) : null,
    data.error && items.length ? h(InfoBar, { tone: 'warning', icon: 'alert-triangle', compact: true, title: tr('Messages couldn’t be read.') },
      h(LinkButton, { icon: 'refresh', onClick: present }, tr('Retry'))) : null,
    body,
    h(Typing, { services, server, roomId, threadId, who }),
    open?.kind === 'react' ? h(EmojiPicker, { anchor: open.anchor, narrow, onClose: close, onPick: ({ name }) => {
      const mine = open.row.event.event.reactions?.some((r) => r.emoji === name && r.hasReacted);
      if (!mine) react(open.row.event.id, name, false);
    } }) : null,
    open?.kind === 'more' ? h(Menu, { anchor: open.anchor, onClose: close, label: tr('Message'), items: open.items }) : null);
}

/** "Bob is typing…", in a line that is always there, so nothing jumps. */
function Typing({ services, server, roomId, threadId, who }) {
  const [, tick] = useState(0);
  const ids = useSubscription(services.typed, () => services.typing.list(roomId, threadId).join(' '));
  useEffect(() => {
    if (!ids) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [ids]);
  const names = services.typing.list(roomId, threadId).map((id) => who(id, server.projection.users.get(id)?.user).name);
  return h('div', { 'data-testid': 'typing', 'aria-live': 'polite', style: { flex: 'none', height: 18, padding: '0 20px', fontSize: 12, color: muted, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' } }, typingText(names));
}
