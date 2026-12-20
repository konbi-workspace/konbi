// "My threads" (Chatto's feature record 044): the rows of the followed threads.
import { ThreadOrder, ThreadRootAuthorFilter } from '@chatto/client/api/threads';
import { tr } from './i18n.js';

export const PAGE = 30;

/** Whether a live event may change the list: a reply, an edit, a deletion, a follow. */
export function changesThreads(event, threads) {
  const kind = event?.event?.case;
  const value = event?.event?.value;
  if (kind === 'threadCreated' || kind === 'threadViewerStateChanged') return true;
  if (kind === 'messagePosted') return !!value?.threadRootEventId;
  // These don't say which thread the message is in.
  return (kind === 'messageEdited' || kind === 'messageRetracted') && (threads ?? []).some((t) => t.roomId === value?.roomId);
}

/** What to ask the server for. `viewerId` isn't needed: the server knows who asks. */
export function threadQuery({ tab = 'followed', status = 'all', order = 'activity', query = '' } = {}, { offset = 0, cursor } = {}) {
  return {
    query: query.trim(), unreadOnly: status === 'unread',
    rootAuthorFilter: tab === 'mine' ? ThreadRootAuthorFilter.VIEWER : ThreadRootAuthorFilter.UNSPECIFIED,
    order: order === 'age' ? ThreadOrder.CREATED : ThreadOrder.ACTIVITY,
    limit: PAGE, offset, ...(cursor ? { cursor } : {}),
  };
}

/** A message on one line, without its marks. */
export function oneLine(body) {
  return String(body ?? '')
    .replace(/```[^\n]*\n?/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(^|\n)\s*(#{1,6}|>|[-*+]|\d+\.)\s+/g, '$1')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, 200);
}

const date = (iso) => (iso ? new Date(iso) : null);

/** A thread of the library's as a row. `order` decides the time it shows. */
export function threadRow(thread, { order = 'activity', viewerId = null } = {}) {
  const root = thread.rootMessage;
  const text = oneLine(root?.event?.body) || (root?.event?.attachments?.length ? tr('A file') : tr('Deleted message'));
  const others = (thread.directMessageParticipants ?? []).filter((u) => u.id !== viewerId);
  const room = thread.isDirectMessage
    ? (others.map((u) => u.displayName || u.login).join(', ') || tr('Notes to self'))
    : `#${thread.roomName}`;
  const author = root?.actor ?? null;
  const second = (thread.participants ?? []).find((u) => u.id !== (author?.id ?? root?.actorId)) ?? null;
  return {
    id: `${thread.roomId} ${thread.threadRootEventId}`, roomId: thread.roomId, rootId: thread.threadRootEventId,
    latestId: thread.latestReply?.id ?? null,
    text, room, unread: !!thread.hasUnreadReplies, author, authorId: root?.actorId ?? '', second,
    at: date(order === 'age' ? root?.createdAt : thread.lastReplyAt ?? root?.createdAt),
  };
}
