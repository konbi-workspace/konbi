// Emoji by name, from the library's list (the one Chatto's reactions use).
import { builtInEmoji, resolveEmoji } from '@chatto/client/messaging/emojiShortcodes';

export const QUICK = ['+1', 'heart', 'joy', 'tada', 'eyes', 'white_check_mark', 'pray', 'open_mouth'];

const shown = (entry, name = entry.names[0]) => ({ name, emoji: entry.emoji });

/** The quick row: [{ name, emoji }]. */
export const quick = () => QUICK.map((name) => ({ name, emoji: resolveEmoji(name).emoji })).filter((e) => e.emoji);

/** Names starting with the words first, then names and tags containing them. */
export function searchEmoji(query, limit = 80, list = builtInEmoji) {
  const wanted = query.trim().toLowerCase().replace(/^:|:$/g, '').replace(/\s+/g, '_');
  if (!wanted) return list.slice(0, limit).map((e) => shown(e));
  const first = [];
  const then = [];
  for (const entry of list) {
    const starts = entry.names.find((n) => n.startsWith(wanted));
    if (starts) { first.push(shown(entry, starts)); continue; }
    const has = entry.names.find((n) => n.includes(wanted));
    if (has || entry.tags?.some((t) => t.startsWith(wanted))) then.push(shown(entry, has ?? entry.names[0]));
  }
  // An exact name leads: ":joy" before "joystick".
  first.sort((a, b) => (b.name === wanted) - (a.name === wanted));
  return [...first, ...then].slice(0, limit);
}
