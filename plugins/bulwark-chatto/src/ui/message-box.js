// Writing into a room or a thread (SPEC 7.1): the message box with its suggestions, the
// message being answered, slow mode, and the bar shown where one can't write.
import { createElement as h, useEffect, useMemo, useState } from 'react';
import { Checkbox, ToolbarButton } from '@plugin-host/ui';
import { slowWait, Threading } from '../lib/actions.js';
import { getApi } from '../lib/host.js';
import { searchEmoji } from '../lib/emoji.js';
import { mentionChoices } from '../lib/suggest.js';
import { throttled } from '../lib/typing.js';
import { Composer } from './composer.js';
import { WaitingFiles } from './compose-files.js';
import { useSubscription } from './hooks.js';
import { Face, line, muted } from './parts.js';
import { useRoom, useWho } from './room.js';
import { tr } from '../lib/i18n.js';

/** Where a room's or a thread's unsent text and files are kept. */
export const draftKey = (roomId, threadId) => (threadId ? `${roomId}:${threadId}` : roomId);

/** Takes files for a message being written, telling of those it can't. */
export const takeFiles = (services, key) => (files) => services.fileDrafts.add(key, files).forEach((problem) => getApi().toast.error(problem));

/** The message box's suggestions for a room: its people, and emoji. */
export function useSuggest(server, roomId, who) {
  return useMemo(() => async (query) => {
    if (query.kind === 'emoji') return searchEmoji(query.name, 6).map((e) => ({ key: e.name, label: `:${e.name}:`, lead: h('span', { style: { fontSize: 18, width: 20, textAlign: 'center' } }, e.emoji), insert: e.emoji }));
    const members = await server.rooms.members(roomId).searchMembers(query.name, 6);
    return mentionChoices(members, query.name, server.viewerId).map((c) => ({ key: c.login, label: `@${c.login}`, hint: c.hint, insert: `@${c.login}`,
      lead: c.member ? h(Face, { person: who(c.member.id, c.member), size: 'xs' }) : h('span', { style: { width: 20, textAlign: 'center', color: muted } }, '@') }));
  }, [server, roomId, who]);
}

function Bar({ narrow, children }) {
  return h('div', { 'data-testid': 'read-only', style: { flex: 'none', margin: narrow ? '0 8px 8px' : '0 16px 16px', padding: '10px 12px', borderRadius: 8, border: line, color: muted, fontSize: 13 } }, children);
}

/**
 *   threadId       writing in this thread; without it, in the room
 *   reply          { id, name, text } of the message being answered
 *   threadSlow     the thread's own slow mode: when one may write again
 */
export function MessageBox({ server, services, roomId, threadId, placeholder, narrow, reply, onCancelReply, threadSlow }) {
  const room = useRoom(server, roomId);
  const who = useWho(server, services);
  const suggest = useSuggest(server, roomId, who);
  const [also, setAlso] = useState(false);
  const [, tick] = useState(0);
  const typing = useMemo(() => throttled(() => server.refreshTyping({ roomId, threadRootId: threadId })), [server, roomId, threadId]);
  const key = draftKey(roomId, threadId);
  const waiting = useSubscription(services.fileDrafts, () => services.fileDrafts.get(key));
  const wait = room ? slowWait(threadId ? threadSlow : room.slowUntil, room.may) : 0;
  useEffect(() => {
    if (!wait) return undefined;
    const timer = setTimeout(() => tick((n) => n + 1), 1000);
    return () => clearTimeout(timer);
  });
  if (!room) return null;
  const { may, threading } = room;
  const allowed = threadId ? may.thread && threading !== Threading.DISABLED : may.post;
  if (!allowed) return h(Bar, { narrow }, threadId ? tr('You can’t answer in this thread.') : tr('Only some people can write here.'));

  const echoes = !!threadId && may.echo && may.post;
  const send = (body, { preview } = {}) => {
    const files = may.attach ? services.fileDrafts.take(key) : [];
    typing.reset();
    onCancelReply?.();
    setAlso(false);
    void services.outbox.send({ roomId, body, threadRootEventId: threadId, inReplyTo: reply?.id, alsoSendToChannel: (echoes && also) || undefined,
      createThread: (!threadId && threading === Threading.REQUIRED) || undefined,
      files: files.length ? files : undefined, linkPreviewToken: preview?.previewToken, linkPreview: preview ?? undefined });
  };
  return h(Composer, {
    prefs: services.composer,
    placeholder, onSend: send, onTyping: typing, drafts: services.drafts, draftKey: key, narrow, services,
    onFiles: may.attach ? takeFiles(services, key) : undefined, ready: may.attach && waiting.length > 0,
    pickers: true, suggest, focusKey: reply?.id, onCancel: reply ? onCancelReply : undefined,
    blocked: wait ? tr('Slow mode: {0} s', wait) : null,
    extra: echoes ? h(Checkbox, { checked: also, onChange: setAlso, label: tr('Also send to the room') }) : null,
  }, reply ? h('div', { 'data-testid': 'replying', style: { display: 'flex', alignItems: 'center', gap: 6, padding: '4px 6px 4px 12px', borderBottom: line, fontSize: 13, color: muted } },
    h('span', { style: { flex: 'none' } }, tr('Replying to')), h('span', { style: { fontWeight: 600, flex: 'none' } }, reply.name),
    h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, reply.text),
    h(ToolbarButton, { icon: 'x', label: tr('Don’t reply'), compact: true, onClick: onCancelReply })) : null,
    may.attach ? h(WaitingFiles, { items: waiting, onDescribe: (item, text) => services.fileDrafts.describe(key, item, text), onRemove: (item) => services.fileDrafts.remove(key, item) }) : null);
}
