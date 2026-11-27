// Thumbnails through the proxy: at most `concurrency` at once (the proxy allows 8
// streams and 300 requests a minute), newest request first, kept as blob URLs in
// a memory cache with a byte budget (LRU). Stats for the POC footer.

export function createThumbs(fetchBytes, { concurrency = 6, budget = 150 * 1024 * 1024 } = {}) {
  const cache = new Map();        // key -> { url, size }
  const waiting = new Map();      // key -> { resolve, reject, promise, run }
  const queue = [];
  let active = 0, bytes = 0;
  const stats = { loaded: 0, ms: 0, waits: 0 };
  const listeners = new Set();
  const changed = () => listeners.forEach((f) => f({ ...stats }));

  function evict() {
    for (const [k, v] of cache) {
      if (bytes <= budget) break;
      URL.revokeObjectURL(v.url); bytes -= v.size; cache.delete(k);
    }
  }
  function pump() {
    while (active < concurrency && queue.length) {
      const key = queue.pop();            // LIFO: what scrolled into view last
      const job = waiting.get(key);
      if (!job || job.started) continue;
      job.started = true; active++;
      const t0 = performance.now();
      job.run().then((data) => {
        const blob = new Blob([data.bytes], { type: data.type || 'image/webp' });
        const url = URL.createObjectURL(blob);
        cache.set(key, { url, size: blob.size }); bytes += blob.size; evict();
        stats.loaded++; stats.ms += performance.now() - t0; changed();
        job.resolve(url);
      }, job.reject).finally(() => { waiting.delete(key); active--; pump(); });
    }
  }
  return {
    get(key, run) {
      const hit = cache.get(key);
      if (hit) { cache.delete(key); cache.set(key, hit); return Promise.resolve(hit.url); }   // refresh LRU order
      const pending = waiting.get(key);
      if (pending) { if (!pending.started) { queue.splice(queue.indexOf(key), 1); queue.push(key); } return pending.promise; }
      let resolve, reject;
      const promise = new Promise((a, b) => { resolve = a; reject = b; });
      waiting.set(key, { resolve, reject, promise, run, started: false });
      queue.push(key); pump();
      return promise;
    },
    /** Drop a request that scrolled away before it started. */
    cancel(key) {
      const job = waiting.get(key);
      if (job && !job.started) { waiting.delete(key); const i = queue.indexOf(key); if (i >= 0) queue.splice(i, 1); job.reject(Object.assign(new Error('cancelled'), { cancelled: true })); }
    },
    noteWait() { stats.waits++; changed(); },
    onStats(f) { listeners.add(f); return () => listeners.delete(f); },
    stats: () => ({ ...stats }),
    size: () => bytes,
  };
}
