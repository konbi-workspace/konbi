// A notification opened is read once its message is on the screen, not before (Chatto's
// feature record 012): the screen says what it waits for, the timeline what it shows.
export function createSeen(markRead) {
  const wanted = new Map();                               // message id -> notification ids
  const read = (ids) => ids.forEach((id) => Promise.resolve(markRead(id)).catch(() => {}));
  return {
    /** Without a message (an invitation), the room opening is enough. */
    expect(eventId, ids) {
      if (!ids.length) return;
      if (eventId) wanted.set(eventId, ids); else read(ids);
    },
    shown(eventId) {
      const ids = wanted.get(eventId);
      if (!ids) return;
      wanted.delete(eventId);
      read(ids);
    },
  };
}
