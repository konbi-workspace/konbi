// A room's pinned messages (Chatto's feature record 037): their rows, and which pins
// this browser has been shown.
import { roomPinsSeenStorageKey } from '@chatto/client/room/pins';

/** The library's pins as rows, in its order (newest pin first). */
export function pinRows(items) {
  return (items ?? []).flatMap(({ message }) => (message?.id ? [{
    id: message.id, actorId: message.actorId, body: message.body ?? '',
    threadId: message.threadRootEventId || null, files: message.attachments?.length ?? 0,
    at: message.createdAt?.toDate?.() ?? null,
  }] : []));
}

/** The address of a pinned message, below /apps/chat. `base`: the room's own. */
export const pinPath = (base, row) => `${base}${row.threadId ? `/t/${encodeURIComponent(row.threadId)}` : ''}/m/${encodeURIComponent(row.id)}`;

/**
 * The library keeps "pins seen" in the browser's storage, which this frame loses when it
 * closes. Kept in the plugin's own storage and put back before the room's pins are read.
 */
export function pinsSeen(storage, { serverId = 'konbi', viewerId, scope = globalThis }) {
  const restored = new Map();
  const key = (roomId) => roomPinsSeenStorageKey(serverId, viewerId, roomId);
  return {
    restore(roomId) {
      if (!restored.has(roomId)) {
        restored.set(roomId, Promise.resolve(storage?.get(key(roomId)))
          .then((value) => { if (value && !scope.localStorage?.getItem(key(roomId))) scope.localStorage?.setItem(key(roomId), value); })
          .catch(() => {}));
      }
      return restored.get(roomId);
    },
    save(roomId) {
      const value = scope.localStorage?.getItem(key(roomId));
      if (value) Promise.resolve(storage?.set(key(roomId), value)).catch(() => {});
    },
  };
}
