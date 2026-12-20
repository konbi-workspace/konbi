// File bytes the previews have already fetched, so going back to a file (or on to one
// fetched ahead) shows it at once. Kept in memory only, least recently used out first.

export const CACHE_TOTAL = 96 * 1024 * 1024;
export const CACHE_EACH = 32 * 1024 * 1024;

export function createByteCache({ total = CACHE_TOTAL, each = CACHE_EACH } = {}) {
  const kept = new Map();                               // key → {promise, size}; oldest first
  const used = () => [...kept.values()].reduce((sum, v) => sum + v.size, 0);
  const trim = () => { for (const [key, v] of kept) { if (used() <= total) return; if (v.size) kept.delete(key); } };
  return {
    each,
    /** The bytes for `key`, from `load()` the first time. Callers don't change them. */
    get(key, load) {
      const hit = kept.get(key);
      if (hit) { kept.delete(key); kept.set(key, hit); return hit.promise; }
      const entry = { size: 0, promise: null };
      kept.set(key, entry);
      entry.promise = Promise.resolve().then(load).then(
        (bytes) => {
          if (kept.get(key) === entry) { if (bytes.byteLength > each) kept.delete(key); else { entry.size = bytes.byteLength; trim(); } }
          return bytes;
        },
        (err) => { if (kept.get(key) === entry) kept.delete(key); throw err; },
      );
      return entry.promise;
    },
    clear() { kept.clear(); },
  };
}
