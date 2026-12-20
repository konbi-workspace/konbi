// People's pictures: read through the proxy once and shown from the frame's own memory.
// Without one, the app's initials and colours (SPEC 7.1).

const RETRY_MS = 60_000;

/** `assets`: lib/files.js `createAssets`. */
export function createAvatars(assets, retryMs = RETRY_MS) {
  const kept = new Map();                                 // path -> address, or null while read
  const listeners = new Set();
  let version = 0;
  // Addresses are signed and change; the path names the picture.
  const nameOf = (url) => String(url).split('?')[0];
  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    /** Grows each time a picture arrives. */
    version: () => version,
    /** The picture's address in the frame; undefined without one, or until it is read. */
    address(url) {
      if (!url) return undefined;
      const key = nameOf(url);
      if (!kept.has(key)) {
        kept.set(key, null);
        assets.hold(`avatar ${key}`, url, 'image/webp').promise
          .then((address) => { kept.set(key, address); version += 1; listeners.forEach((l) => l()); })
          .catch(() => { setTimeout(() => kept.delete(key), retryMs); });
      }
      return kept.get(key) ?? undefined;
    },
  };
}
