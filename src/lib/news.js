// news-service through Bulwark's proxy. Pictures come the same way: the browser asks no other site.
export const CREDENTIAL = 'service';

// The webmail lets a person have 8 requests running at once and refuses the rest: pictures
// wait their turn, so that most of them stay free for the page and what is clicked.
export const PICTURES_AT_ONCE = 4;

export class NewsError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function newsClient(api) {
  let origin = null;
  const pictures = new Map();          // key → promise of a blob: URL
  const waiting = [];
  let running = 0;
  const next = () => {
    while (running < PICTURES_AT_ONCE && waiting.length) {
      const { work, done, failed } = waiting.shift();
      running += 1;
      work().then(done, failed).finally(() => { running -= 1; next(); });
    }
  };
  const inTurn = (work) => new Promise((done, failed) => { waiting.push({ work, done, failed }); next(); });

  async function call(method, path, body, binary = false, headers = {}, whole = false) {
    if (!origin) {
      const list = await api.proxy.accounts();
      const found = (Array.isArray(list) ? list : []).find((a) => a.credentialId === CREDENTIAL);
      if (!found?.connected || !found.origin) throw new NewsError(403, 'unavailable');
      origin = String(found.origin).replace(/\/+$/, '');
    }
    const init = { method, headers: { accept: binary ? '*/*' : 'application/json', ...headers }, responseType: binary ? 'arraybuffer' : 'text' };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await api.proxy.fetch(CREDENTIAL, origin + path, init);
    if (!res || res.proxyError) throw new NewsError(0, res?.proxyError ?? 'unreachable');
    const ok = res.status >= 200 && res.status < 300;
    if ((ok || res.status === 206) && binary) return whole ? res : res.body;
    let data = null;
    try { data = JSON.parse(typeof res.body === 'string' ? res.body : new TextDecoder().decode(res.body)); } catch { data = null; }
    if (!ok || !data) throw new NewsError(res.status, data?.error ?? 'unreachable');
    return data;
  }

  const query = (values) => Object.entries(values).filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

  return {
    news: (tag, unread, since) => call('GET', `/news?${query({ tag, unread: unread ? '1' : null, since: unread ? since : null, ui: api.i18n.locale })}`),
    setLanguage: (choice) => call('POST', '/language', { choice, ui: api.i18n.locale }),
    mark: (urls, read) => call('POST', '/read', { urls, read }),
    markAll: (tag) => call('POST', '/read', { all: true, tag }),
    feed: (id) => call('GET', `/feed?${query({ id })}`),
    setFeed: (values) => call('POST', '/feed', values),
    refresh: () => call('POST', '/refresh', {}),
    exportSources: () => call('GET', '/opml'),
    importSources: (opml) => call('POST', '/opml', { opml }),
    sources: () => call('GET', '/sources'),
    article: (url, original, translate) => call('GET', `/article?${query({ url, original: original ? '1' : null, translate: translate ? '1' : null })}`),
    addTag: (name) => call('POST', '/tags', { name }),
    removeTag: (name) => call('DELETE', `/tags?${query({ name })}`),
    addSource: (url, theme, selector) => call('POST', '/sources', { url, theme, selector }),
    removeSource: (source) => call('DELETE', `/sources?${query({ feed: source.feed, page: source.page })}`),
    offer: (feed, action) => call('POST', '/offers', { feed, action }),
    // Feed's podcasts (the shows are followed in Miniflux, the sound comes through the service).
    podcasts: () => call('GET', '/podcasts'),
    podcast: (id) => call('GET', `/podcast?${query({ id })}`),
    addPodcast: (url) => call('POST', '/podcasts', { url }),
    removePodcast: (id) => call('DELETE', `/podcasts?${query({ id })}`),
    heard: (episode, pos, done) => call('POST', '/podcast/state', { episode, pos, done }),
    /** A piece of an episode's sound: { bytes, total, type }. */
    async audio(episode, from, to) {
      const res = await call('GET', `/podcast/audio?${query({ episode })}`, undefined, true, { Range: `bytes=${from}-${to}` }, true);
      const header = (name) => Object.entries(res.headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1];
      const bytes = res.body instanceof Uint8Array ? res.body : new Uint8Array(res.body ?? new ArrayBuffer(0));
      return { bytes, total: Number(/\/(\d+)$/.exec(String(header('content-range') ?? ''))?.[1]) || bytes.byteLength, type: String(header('content-type') ?? 'audio/mpeg').split(';')[0] };
    },
    cover(id) { return this.picture(`cover:${id}`); },
    // Explore: the directory of sites and podcasts to follow.
    explore: (params) => call('GET', `/explore?${query(params)}`),
    follow: (url, kind, cat) => call('POST', '/explore/follow', { url, kind, cat }),
    picture(key) {
      if (!pictures.has(key)) {
        const where = key.startsWith('cover:') ? `/podcast/cover?${query({ id: key.slice(6) })}` : `/image/${key}`;
        pictures.set(key, inTurn(() => call('GET', where, undefined, true))
          .then((bytes) => URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })))
          .catch(() => { pictures.delete(key); return null; }));
      }
      return pictures.get(key);
    },
  };
}
