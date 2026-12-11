// Messages on their way (SPEC 12): shown at once, marked until the server has them, and
// sent again with the same key, so nothing appears twice. One outbox per frame, so a
// message survives a change of room.
import { tr } from './i18n.js';

// Connect codes worth trying again by itself: unknown, deadline, aborted (many people
// writing at once), unavailable.
const TRANSIENT = new Set([2, 4, 10, 14]);
export const ATTEMPTS = 5;

export function reason(error) {
  if (error?.name === 'MessageSendExpiredError') return tr('Not sent. Check the conversation before writing it again.');
  if (error?.code === 7) return tr('You can’t write here.');
  if (error?.code === 8) return tr('Slow mode: wait a moment, then try again.');
  return tr('Not sent.');
}

/**
 *   prepare({ roomId, body, threadRootEventId, inReplyTo, alsoSendToChannel, createThread,
 *             files, linkPreviewToken }, onProgress(0..1)) -> { send() }
 *   onSent(item, result)    after the server accepted it
 */
export function createOutbox({ prepare, onSent = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => new Date() }) {
  let items = [];
  let count = 0;
  const listeners = new Set();
  const change = (next) => { items = next; listeners.forEach((l) => l()); };
  const patch = (key, values) => change(items.map((i) => (i.key === key ? { ...i, ...values } : i)));
  const has = (key) => items.some((i) => i.key === key);

  async function attempt(key) {
    for (let n = 1; ; n += 1) {
      const item = items.find((i) => i.key === key);
      if (!item) return;                                  // discarded meanwhile
      try {
        const result = await item.operation.send();
        // First show the real one, then take this one away: never neither.
        try { onSent(item, result); } finally { change(items.filter((i) => i.key !== key)); }
        return;
      } catch (error) {
        if (!has(key)) return;
        if (n >= ATTEMPTS || !TRANSIENT.has(error?.code)) {
          patch(key, { state: 'failed', error: reason(error), final: error?.name === 'MessageSendExpiredError' });
          return;
        }
        await wait(300 * 2 ** (n - 1));
      }
    }
  }

  // A conversation's messages go one after the other, so that they arrive in the order
  // written. A failed one doesn't hold the next, nor does an upload hold what is written
  // after it.
  const turns = new Map();                                // a conversation -> its last turn
  function inTurn(item) {
    const place = `${item.roomId} ${item.threadRootEventId ?? ''}`;
    const before = turns.get(place);
    const done = before ? before.then(() => attempt(item.key)) : attempt(item.key);
    if (!item.files?.length) {
      const turn = done.catch(() => {}).then(() => { if (turns.get(place) === turn) turns.delete(place); });
      turns.set(place, turn);
    }
    return done;
  }

  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    /** The same array until something changes. */
    all: () => items,
    send(input) {
      count += 1;
      const key = `pending-${count}`;
      const operation = prepare(input, (progress) => { if (has(key)) patch(key, { progress }); });
      const item = { ...input, key, createdAt: now().toISOString(), state: 'sending', operation };
      change([...items, item]);
      return inTurn(item);
    },
    retry(key) {
      if (!items.some((i) => i.key === key && i.state === 'failed' && !i.final)) return Promise.resolve();
      patch(key, { state: 'sending', error: undefined });
      return inTurn(items.find((i) => i.key === key));
    },
    discard(key) { change(items.filter((i) => i.key !== key)); },
  };
}

/** A conversation's items on their way, as timeline events. */
export function pendingEvents(items, { roomId, threadRootEventId = null, viewerId }) {
  return items.filter((i) => i.roomId === roomId && (i.threadRootEventId ?? null) === threadRootEventId).map((i) => ({
    id: i.key, createdAt: i.createdAt, actorId: viewerId, pending: { state: i.state, error: i.error, final: i.final, progress: i.progress },
    event: { kind: 'messagePosted', roomId, body: i.body, reactions: [], replyCount: 0, threadParticipants: [], linkPreview: i.linkPreview,
      attachments: (i.files ?? []).map(({ file, description }, n) => ({ id: `${i.key}-${n}`, filename: file.name, contentType: file.type, size: file.size, description })),
      threadRootEventId: threadRootEventId ?? undefined, inReplyTo: i.inReplyTo },
  }));
}
