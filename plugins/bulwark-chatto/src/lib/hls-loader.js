// How hls.js reads a video's playlists and parts: through the plugin proxy, since the
// frame can't reach Chat's server itself. No React.

const newStats = () => ({
  aborted: false, loaded: 0, retry: 0, total: 0, chunkCount: 0, bwEstimate: 0,
  loading: { start: 0, first: 0, end: 0 }, parsing: { start: 0, end: 0 }, buffering: { start: 0, first: 0, end: 0 },
});

/** A loader class for hls.js. `read(url)` resolves to an ArrayBuffer. */
export function proxyLoader(read, now = () => performance.now()) {
  return class ProxyLoader {
    context = null;
    stats = newStats();
    #callbacks = null;
    #timer = null;

    load(context, config, callbacks) {
      this.context = context;
      this.#callbacks = callbacks;
      const stats = this.stats;
      stats.loading.start = now();
      const limit = config?.loadPolicy?.maxLoadTimeMs ?? config?.timeout;
      if (limit > 0 && Number.isFinite(limit)) this.#timer = setTimeout(() => this.#end()?.onTimeout(stats, context, null), limit);
      read(context.url).then((body) => {
        const to = this.#end();
        if (!to) return;
        stats.loading.first = stats.loading.end = Math.max(now(), stats.loading.start + 1);
        stats.loaded = stats.total = body.byteLength;
        const data = context.responseType === 'arraybuffer' ? body : new TextDecoder().decode(body);
        // The address asked for: the playlist's own lines are relative to it.
        to.onSuccess({ url: context.url, data, code: 200 }, stats, context, null);
      }, (error) => {
        this.#end()?.onError({ code: error?.status ?? 0, text: error?.message ?? 'unreadable' }, context, null, stats);
      });
    }

    /** The callbacks, once: afterwards this load is over. */
    #end() {
      clearTimeout(this.#timer);
      const callbacks = this.#callbacks;
      this.#callbacks = null;
      return callbacks;
    }

    abort() {
      const callbacks = this.#end();
      if (!callbacks) return;
      this.stats.aborted = true;
      callbacks.onAbort?.(this.stats, this.context, null);
    }

    destroy() { this.#end(); }

    getCacheAge() { return null; }

    getResponseHeader() { return null; }
  };
}
