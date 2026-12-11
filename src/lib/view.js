// The library's people and messages as what ui/message.js draws. Plain values in, plain
// values out.
import { resolveEmoji } from '@chatto/client/messaging/emojiShortcodes';
import { presenceName } from './rooms.js';
import { customStatus } from './status.js';
import { clockLabel, dateLabel, dateTimeLabel, timeLabel } from './timeline.js';
import { tr } from './i18n.js';

/** A person to draw. `user` is any of the library's user views; `addresses` { login: mail }. */
export function person(id, user, { addresses = {}, presence, picture } = {}) {
  const login = user?.login ?? '';
  if (user?.deleted) return { id, name: 'Deleted user', email: id, login: '' };
  const status = customStatus(user);
  return { id, login, name: user?.displayName || login || tr('Someone'), email: addresses[login] || login || id, presence: presenceName(presence ?? user?.presenceStatus), ...(status ? { status } : {}), ...(picture ? { src: picture } : {}) };
}

export function reaction(r) {
  const found = resolveEmoji(r.emoji);
  const names = (r.users ?? []).map((u) => u.displayName).filter(Boolean);
  const others = r.count - names.length;
  return { name: r.emoji, emoji: found.kind === 'unicode' ? found.emoji : `:${r.emoji}:`, count: r.count, mine: r.hasReacted,
    title: names.length ? `${names.join(', ')}${others > 0 ? tr(' and {0} more', others) : ''}` : undefined };
}

const excerpt = (text) => String(text ?? '').replace(/\s+/g, ' ').slice(0, 140);

/**
 * A message row (lib/timeline.js) as ui/message.js's `message`.
 *   who(userId, actor)  the person
 *   find(eventId)       another event of the conversation, for the one answered
 */
export function message(row, { who, find = () => null }) {
  const { event } = row;
  const payload = event.event;
  const answered = payload.inReplyTo ? find(payload.inReplyTo) : null;
  return {
    id: event.id,
    person: who(row.actorId, event.actor),
    time: timeLabel(row.at),
    clock: clockLabel(row.at),
    fullTime: dateTimeLabel(row.at, { dateStyle: 'medium', timeStyle: 'medium' }),
    body: payload.body,
    deleted: row.deleted,
    edited: !row.deleted && !!payload.updatedAt,
    mention: row.mention,
    note: payload.echoOfEventId ? tr('replied in a thread') : null,
    reply: payload.inReplyTo && !payload.echoOfEventId
      ? (answered ? { name: who(answered.actorId, answered.actor).name, text: excerpt(answered.event?.body) || tr('a file') } : { name: '', text: tr('an earlier message') }) : null,
    files: row.deleted ? [] : payload.attachments ?? [],
    preview: row.deleted ? null : payload.linkPreview ?? null,
    reactions: (payload.reactions ?? []).filter((r) => r.count > 0).map(reaction),
    thread: payload.replyCount > 0 ? { count: payload.replyCount, people: (payload.threadParticipants ?? []).slice(0, 3).map((u) => who(u.id, u)),
      last: payload.lastReplyAt ? dateLabel(new Date(payload.lastReplyAt), { day: 'numeric', month: 'short' }) : null } : null,
  };
}
