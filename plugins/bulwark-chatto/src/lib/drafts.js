// What was typed and not sent, per conversation: kept in memory, and in Bulwark's plugin
// storage so it survives a reload. Another account in this browser has its own keys.
export function createDrafts(storage, owner, wait = 500) {
  const memory = new Map();
  const timers = new Map();
  const name = (key) => `draft:${owner}:${key}`;
  const save = (key) => {
    timers.delete(key);
    const text = memory.get(key);
    Promise.resolve(text ? storage?.set(name(key), text) : storage?.remove(name(key))).catch(() => {});
  };
  return {
    /** What is known now, without waiting. */
    peek: (key) => memory.get(key),
    async load(key) {
      if (memory.has(key)) return memory.get(key);
      let stored = '';
      try { stored = (await storage?.get(name(key))) || ''; } catch { /* no storage: memory only */ }
      if (!memory.has(key)) memory.set(key, typeof stored === 'string' ? stored : '');
      return memory.get(key);
    },
    set(key, text) {
      memory.set(key, text);
      clearTimeout(timers.get(key));
      if (!text) return save(key);                        // sent or cleared: at once
      timers.set(key, setTimeout(() => save(key), wait));
    },
  };
}
