// The plugin frame has an opaque origin: reading window.localStorage throws there, and
// @chatto/client reads it. Give it storage that lives only as long as the frame, so
// nothing about anyone's chats stays in the browser. Must be imported first.
export function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: (k) => { map.delete(String(k)); },
    clear: () => map.clear(),
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

export function installStorage(scope) {
  for (const name of ['localStorage', 'sessionStorage']) {
    try { void scope[name]?.length; if (scope[name]) continue; } catch { /* sandboxed */ }
    Object.defineProperty(scope, name, { value: memoryStorage(), configurable: true });
  }
}

/** Web Locks refuse an opaque origin too; the library works without them (one frame). */
export function removeLocks(navigator) {
  try { Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true }); } catch { /* not replaceable */ }
}

if (typeof window !== 'undefined') { installStorage(window); removeLocks(window.navigator); }
