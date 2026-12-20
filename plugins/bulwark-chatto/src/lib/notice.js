// A room's notice (Chatto's feature record 054): what is shown, what was dismissed in
// this browser, and what may be published.
export const MAX_NOTICE = 4000;                           // Unicode code points, as the server counts

/** The library's notice as shown, or null when there is none. */
export function noticeView(notice) {
  if (!notice?.body) return null;
  return { body: notice.body, version: notice.version, publication: notice.publicationId, at: notice.publishedAt?.toDate?.() ?? null };
}

export const length = (text) => [...String(text)].length;

/** What may be done with a draft over the current notice. */
export function noticeActions(draft, current) {
  const fits = !!draft.trim() && length(draft) <= MAX_NOTICE;
  const changed = draft !== (current?.body ?? '');
  return { update: fits && changed && !!current, announce: fits && changed, clear: !!current };
}

/** Which publication of each room was dismissed here; only its identifier is kept. */
export function dismissals(storage, viewerId) {
  const key = (roomId) => `notice:${viewerId}:${roomId}`;
  const known = new Map();
  const listeners = new Set();
  return {
    subscribe(l) { listeners.add(l); return () => listeners.delete(l); },
    /** Undefined until read. */
    get: (roomId) => known.get(roomId),
    read(roomId) {
      return Promise.resolve(storage?.get(key(roomId))).catch(() => null).then((value) => {
        if (!known.has(roomId)) { known.set(roomId, value ?? null); listeners.forEach((l) => l()); }
      });
    },
    dismiss(roomId, publication) {
      known.set(roomId, publication);
      listeners.forEach((l) => l());
      Promise.resolve(storage?.set(key(roomId), publication)).catch(() => {});
    },
  };
}
