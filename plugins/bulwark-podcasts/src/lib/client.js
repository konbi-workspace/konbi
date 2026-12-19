// news-service's podcast routes through Bulwark's proxy. Sound and pictures come the same way:
// the browser asks no other site.
export const CREDENTIAL = 'service';

export class PodcastError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

export function podcastClient(api) {
  let origin = null;
  const covers = new Map();
  async function call(method, path, body, binary = false, headers = {}) {
    if (!origin) {
      const found = (await api.proxy.accounts())?.find((a) => a.credentialId === CREDENTIAL);
      if (!found?.connected || !found.origin) throw new PodcastError(403, 'unavailable');
      origin = String(found.origin).replace(/\/+$/, '');
    }
    const init = { method, headers: { accept: binary ? '*/*' : 'application/json', ...headers }, responseType: binary ? 'arraybuffer' : 'text' };
    if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
    const res = await api.proxy.fetch(CREDENTIAL, origin + path, init);
    if (!res || res.proxyError) throw new PodcastError(0, res?.proxyError ?? 'unreachable');
    const ok = res.status >= 200 && res.status < 300;
    if (ok && binary) return res;
    let data = null;
    try { data = JSON.parse(typeof res.body === 'string' ? res.body : new TextDecoder().decode(res.body)); } catch { data = null; }
    if (!ok || !data) throw new PodcastError(res.status, data?.error ?? 'unreachable');
    return data;
  }
  const query = (values) => Object.entries(values).filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const bytesOf = (body) => (body instanceof Uint8Array ? body : new Uint8Array(body ?? new ArrayBuffer(0)));

  return {
    shows: () => call('GET', '/podcasts'),
    show: (id) => call('GET', `/podcast?${query({ id })}`),
    add: (url) => call('POST', '/podcasts', { url }),
    remove: (id) => call('DELETE', `/podcasts?${query({ id })}`),
    heard: (episode, pos, done) => call('POST', '/podcast/state', { episode, pos, done }),
    directory: (cat, q) => call('GET', `/explore?${query({ kind: 'podcast', cat, q })}`),
    /** A piece of an episode's sound: { bytes, total, type }; total is null when not told. */
    async audio(episode, from, to) {
      const res = await call('GET', `/podcast/audio?${query({ episode })}`, undefined, true, { Range: `bytes=${from}-${to}` });
      const header = (name) => Object.entries(res.headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1];
      const bytes = bytesOf(res.body);
      return { bytes, total: Number(/\/(\d+)$/.exec(String(header('content-range') ?? ''))?.[1]) || null, type: String(header('content-type') ?? 'audio/mpeg').split(';')[0] };
    },
    /** A followed show's picture, or one of the directory's, as a blob: URL, or null. */
    cover(id, listed = false) {
      const path = `${listed ? '/explore' : '/podcast'}/cover?${query({ id })}`;
      if (!covers.has(path)) {
        covers.set(path, call('GET', path, undefined, true)
          .then((res) => URL.createObjectURL(new Blob([bytesOf(res.body)], { type: 'image/jpeg' })))
          .catch(() => { covers.delete(path); return null; }));
      }
      return covers.get(path);
    },
  };
}
