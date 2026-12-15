// The song heard in Drive as one's status in Chat (api.ui.setNowPlaying there, with the
// person's say-so). The status there was before comes back when the music stops; one chosen
// by hand while it plays is left alone.
export const NOTE = '🎵';
export const KEPT_FOR = 20 * 60_000;                      // the status ends by itself if the tab goes
const MOST = 80;

const cut = (text) => { const letters = [...text]; return letters.length > MOST ? `${letters.slice(0, MOST - 1).join('')}…` : text; };
const plain = (status) => {
  if (!status?.emoji && !status?.text) return null;
  const at = status.expiresAt;
  const expiresAt = at ? (typeof at.toDate === 'function' ? at.toDate() : new Date(at)).toISOString() : null;
  return { emoji: status.emoji, text: status.text, expiresAt };
};

/** `read()`: the status now, as Chatto has it; `set(status)` and `clear()` change it. */
export function createNowPlaying({ read, set, clear, now = () => Date.now() }) {
  let before = null;                                      // the person's own status, to put back
  let on = false;                                         // a song's status was set from here
  let queue = Promise.resolve();
  const apply = async (title) => {
    const current = plain(await read());
    const ours = current?.emoji === NOTE;
    if (title) {
      if (on && current && !ours) return;                 // chosen by hand since: it stays
      if (!on && !ours) before = current;
      await set({ emoji: NOTE, text: cut(title), expiresAt: new Date(now() + KEPT_FOR).toISOString() });
      on = true;
      return;
    }
    const was = before;
    before = null; on = false;
    if (!ours) return;
    if (was && (!was.expiresAt || Date.parse(was.expiresAt) > now())) await set(was);
    else await clear();
  };
  // One change after the other, in the order they were asked.
  return (title) => { queue = queue.then(() => apply(title)); const done = queue; queue = queue.catch(() => {}); return done; };
}
