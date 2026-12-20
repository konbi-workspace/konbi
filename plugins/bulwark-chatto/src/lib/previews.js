// Each conversation's last message, for the list: read once, and again when the room says
// something newer was written.
import { createRoomTimelineAPI } from '@chatto/client/api/roomTimeline';

const AT_ONCE = 4;

/** One line of a message's text, without the marks of its formatting. */
export const oneLine = (body) => String(body ?? '')
  .replace(/```[\s\S]*?```/g, ' … ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(>|#{1,6}\s|[-*+]\s)/gm, '')
  .replace(/(\*\*|__|~~|`)/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);

/** The last message of a page of a room's events: { text, file, actor, actorId, at }, or null. */
export function lastMessage(events) {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    const payload = event.event;
    if (payload?.kind !== 'messagePosted' || (payload.body == null && !payload.attachments?.length)) continue;
    return { text: oneLine(payload.body), file: payload.attachments?.[0]?.filename ?? null, actor: event.actor ?? null, actorId: event.actorId, at: event.createdAt };
  }
  return null;
}

export function createPreviews(read) {
  const known = new Map();                                // roomId -> { stamp, last }
  const listeners = new Set();
  const waiting = [];
  let running = 0;
  const next = () => {
    while (running < AT_ONCE && waiting.length) {
      const { roomId, stamp } = waiting.shift();
      running += 1;
      read(roomId).then((events) => {
        if (known.get(roomId)?.stamp !== stamp) return;
        known.set(roomId, { stamp, last: lastMessage(events) });
        for (const tell of listeners) tell();
      }).catch(() => {}).finally(() => { running -= 1; next(); });
    }
  };
  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    get: (roomId) => known.get(roomId)?.last ?? null,
    /** `stamp` changes when the room has something newer. */
    want(roomId, stamp) {
      const have = known.get(roomId);
      if (have && have.stamp === stamp) return;
      known.set(roomId, { stamp, last: have?.last ?? null });
      waiting.push({ roomId, stamp });
      next();
    },
  };
}

const made = new WeakMap();
/** The previews of one connection. */
export function previewsOf(server) {
  if (!made.has(server)) {
    const api = server.connection.getAPI(createRoomTimelineAPI);
    made.set(server, createPreviews(async (roomId) => (await api.getRoomEvents({ roomId, limit: 12 })).events));
  }
  return made.get(server);
}
