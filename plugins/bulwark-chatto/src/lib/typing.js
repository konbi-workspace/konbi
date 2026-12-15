// Who is typing, from the live events. Chatto's own client shows it for six seconds
// after the last sign, and sends one at most every two.
import { tr } from './i18n.js';
export const SHOWN_MS = 6000;
export const SEND_EVERY_MS = 2000;

export function createTyping({ viewerId, now = () => Date.now() }) {
  const seen = new Map();                                 // "room thread person" -> until
  const key = (roomId, thread, userId) => `${roomId} ${thread || ''} ${userId}`;
  return {
    /** A realtime event. True when the list may have changed. */
    take(event) {
      const userId = event?.actorId;
      const value = event?.event?.value;
      if (!userId || !value?.roomId || userId === viewerId()) return false;
      const at = key(value.roomId, value.threadRootEventId, userId);
      if (event.event.case === 'userTyping') { seen.set(at, now() + SHOWN_MS); return true; }
      if (event.event.case === 'messagePosted') return seen.delete(at) || seen.delete(key(value.roomId, '', userId));
      return false;
    },
    /** The people typing in a conversation. */
    list(roomId, thread = null) {
      const start = `${roomId} ${thread || ''} `;
      const out = [];
      for (const [at, until] of seen) {
        if (until <= now()) seen.delete(at);
        else if (at.startsWith(start)) out.push(at.slice(start.length));
      }
      return out;
    },
  };
}

export function typingText(names) {
  if (!names.length) return '';
  if (names.length === 1) return tr('{0} is typing…', names[0]);
  if (names.length === 2) return tr('{0} and {1} are typing…', names[0], names[1]);
  return tr('Several people are typing…');
}

/** Calls `send` for a key press, at most every two seconds. */
export function throttled(send, now = () => Date.now()) {
  let last = -Infinity;
  const press = () => { if (now() - last < SEND_EVERY_MS) return; last = now(); Promise.resolve(send()).catch(() => {}); };
  press.reset = () => { last = -Infinity; };
  return press;
}
