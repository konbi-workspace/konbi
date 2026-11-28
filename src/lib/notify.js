// Notifications as what the screen, the menu and the pop-ups show (Chatto's feature
// record 012). Plain values in, plain values out.
import { NotificationAttentionLevel, NotificationSignalKind as Kind, groupNotificationOccurrences } from '@chatto/client/api/notifications';
import { resolveEmoji } from '@chatto/client/messaging/emojiShortcodes';
import { dayLabel, timeLabel } from './timeline.js';

export const TYPES = [
  { value: 'all', label: 'All types' }, { value: 'reactions', label: 'Reactions' },
  { value: 'replies', label: 'Replies' }, { value: 'mentions', label: 'Mentions' },
];
const OF = {
  reactions: [Kind.REACTION],
  replies: [Kind.REPLY, Kind.FOLLOWED_THREAD],
  mentions: [Kind.DIRECT_MENTION, Kind.ROLE_MENTION, Kind.HERE, Kind.ALL],
};
export const ofType = (occurrence, type) => !OF[type] || OF[type].includes(occurrence.signalKind);
export const important = (occurrence) => occurrence.attentionLevel === NotificationAttentionLevel.IMPORTANT;

const ICONS = {
  [Kind.DIRECT_MESSAGE]: 'message', [Kind.ROOM_MESSAGE]: 'hash', [Kind.FOLLOWED_ROOM]: 'hash',
  [Kind.DIRECT_MENTION]: 'at', [Kind.ROLE_MENTION]: 'at', [Kind.HERE]: 'at', [Kind.ALL]: 'at',
  [Kind.REPLY]: 'arrow-back-up', [Kind.FOLLOWED_THREAD]: 'message-circle', [Kind.ROOM_INVITATION]: 'user-plus',
};

const emojiOf = (name) => {
  const found = resolveEmoji(name);
  if (found.kind === 'unicode') return found.emoji;
  // A name without a picture here is written as one; a sign that is already one stays.
  return /^[\w+-]+$/.test(name) ? `:${name}:` : name;
};

const listed = (names) => {
  if (names.length < 3) return names.join(' and ') || 'Someone';
  return `${names[0]} and ${names.length - 1} others`;
};

const actorName = (o) => o.actor?.displayName || o.actor?.login || 'Someone';

/** One sentence for one row, which may stand for several of the same kind. No previews. */
export function summary(occurrences) {
  const first = occurrences[0];
  const names = listed([...new Map(occurrences.map((o) => [o.actor?.id ?? '', actorName(o)])).values()]);
  const n = occurrences.length;
  switch (first.signalKind) {
    case Kind.DIRECT_MESSAGE: return n > 1 ? `${names} sent you ${n} messages` : `${names} sent you a message`;
    case Kind.ROOM_MESSAGE:
    case Kind.FOLLOWED_ROOM: return n > 1 ? `${names} posted ${n} messages` : `${names} posted a message`;
    case Kind.DIRECT_MENTION: return `${names} mentioned you`;
    case Kind.ROLE_MENTION: return `${names} mentioned your role`;
    case Kind.HERE: return `${names} mentioned @here`;
    case Kind.ALL: return `${names} mentioned @all`;
    case Kind.REPLY: return `${names} replied to you`;
    case Kind.FOLLOWED_THREAD: return `${names} replied in a thread you follow`;
    case Kind.REACTION: return `${names} reacted ${[...new Set(occurrences.map((o) => emojiOf(o.reactionEmoji)))].join(' ')}`;
    case Kind.ROOM_INVITATION: return `${names} invited you to a room`;
    default: return 'Something new for you';
  }
}

/** The sign on the writer's picture: why one is told. */
export const cause = (o) => (o.signalKind === Kind.REACTION ? { emoji: emojiOf(o.reactionEmoji) } : { icon: ICONS[o.signalKind] ?? 'bell' });

/** The address of what a notification is about, below /apps/chat. Null without a room. */
export function targetPath(o) {
  const room = o.room?.id;
  if (!room) return null;
  const message = o.signalKind === Kind.ROOM_INVITATION || !o.eventId ? '' : `/m/${encodeURIComponent(o.eventId)}`;
  const thread = message && o.threadRootId ? `/t/${encodeURIComponent(o.threadRootId)}` : '';
  return `r/${encodeURIComponent(room)}${thread}${message}`;
}

/** Today: how long ago. Before: the time of day. */
export function whenLabel(date, now = new Date(), locale = undefined) {
  if (dayLabel(date, now, locale) !== 'Today') return timeLabel(date, locale);
  const minutes = Math.max(0, Math.floor((now - date) / 60_000));
  if (minutes < 1) return 'now';
  return minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`;
}

/** Rows under day headings, in the order given: [{ label, items }]. */
export function byDay(items, dateOf, now = new Date(), locale = undefined) {
  const days = [];
  for (const item of items) {
    const date = dateOf(item);
    const label = date && !Number.isNaN(date.getTime()) ? dayLabel(date, now, locale) : 'Earlier';
    if (days.at(-1)?.label !== label) days.push({ label, items: [] });
    days.at(-1).items.push(item);
  }
  return days;
}

/** The list's rows for a filter: `status` 'all' or 'unread', `type` one of TYPES. */
export function notificationRows(occurrences, { status = 'all', type = 'all' } = {}) {
  return groupNotificationOccurrences(occurrences.filter((o) => ofType(o, type)))
    .filter((g) => status !== 'unread' || g.unread)
    .map((g) => {
      const shown = g.unread ? g.occurrences.filter((o) => o.unread) : g.occurrences;
      const open = g.openTarget;
      return {
        id: g.id, ids: g.occurrences.map((o) => o.id), unread: g.unread, at: new Date(g.latestAt),
        text: summary(shown), actor: shown[0].actor, cause: cause(shown[0]), room: open?.room ?? null, direct: open?.signalKind === Kind.DIRECT_MESSAGE,
        path: open && open.targetSupported !== false ? targetPath(open) : null,
        eventId: open?.eventId || null, unreadIds: g.occurrences.filter((o) => o.unread).map((o) => o.id),
      };
    });
}

/** The ids of everything read: what “Dismiss read” deletes. */
export const readIds = (occurrences) => occurrences.filter((o) => !o.unread).map((o) => o.id);
