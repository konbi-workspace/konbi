// What the message box offers while typing: people after "@", emoji after ":". No React.
import { emojiShortcodeQuery } from '@chatto/client/messaging/emojiShortcodes';
import { tr } from './i18n.js';

const MENTION = /(^|[^\p{L}\p{N}_.@-])@([\p{L}\p{N}_.-]*)$/u;

/** { kind: 'mention' | 'emoji', name, start, end } for the text before the cursor, or null. */
export function queryAt(text, cursor) {
  const before = text.slice(0, cursor);
  if ((before.match(/```/g)?.length ?? 0) % 2) return null;   // inside a code block
  if ((before.slice(before.lastIndexOf('\n') + 1).match(/`/g)?.length ?? 0) % 2) return null;
  const mention = before.match(MENTION);
  if (mention) return { kind: 'mention', name: mention[2], start: cursor - mention[2].length - 1, end: cursor };
  const emoji = emojiShortcodeQuery(before);
  // Two letters first, so that ":)" and a time like "10:3" suggest nothing.
  if (emoji && emoji.name.length >= 2 && /^\p{L}/u.test(emoji.name)) return { kind: 'emoji', name: emoji.name, start: emoji.start, end: cursor };
  return null;
}

/** The text with `insert` in place of from..to, and where the cursor then goes. */
export function insertAt(text, insert, from, to = from) {
  return { text: text.slice(0, from) + insert + text.slice(to), cursor: from + insert.length };
}

// The account the Chat service works with (konbi/infra); nobody to write to.
export const SERVICE_LOGIN = 'konbi-service';

/** Whether a member of the directory is somebody to offer. */
export const isPerson = (m) => !m.deleted && !!m.login && m.login !== SERVICE_LOGIN;

const EVERYONE = [
  { login: 'all', hint: tr('Everyone in this room') },
  { login: 'here', hint: tr('Everyone here now') },
];

/** The people to offer: the room's matching members, then @all and @here. */
export function mentionChoices(members, name, viewerId, limit = 6) {
  const wanted = name.toLocaleLowerCase();
  const people = members.filter((m) => isPerson(m) && m.id !== viewerId).slice(0, limit);
  return [...people.map((m) => ({ login: m.login, hint: m.displayName, member: m })), ...EVERYONE.filter((e) => e.login.startsWith(wanted))];
}
