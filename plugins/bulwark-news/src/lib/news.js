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

// What was last shown is kept with the plugin's own storage (the page runs in a sandbox: no localStorage),
// so that the page has something to show at once while the server answers.
const KEPT = 'last-news:';
const KEPT_MOST = 400_000;
const place = (api, tag, unread) => `${KEPT}${api.i18n.locale || ''}:${tag ?? ''}:${unread ? 1 : 0}`;
// Pictures asked within a moment go in one request: each request has a cost of its own through the proxy.
const BATCH = 24;
const BATCH_WAIT = 20;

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

  const asked = [];
  let flushing = null;
  const alone = (key) => inTurn(() => call('GET', `/image/${key}`, undefined, true)).catch(() => null);
  const bytesOf = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  function flush() {
    flushing = null;
    while (asked.length) {
      const group = asked.splice(0, BATCH);
      // The ones the server has ready come together; the others (made on asking) one by one.
      inTurn(() => call('GET', `/images?keys=${group.map((g) => g.key).join(',')}`)).catch(() => ({})).then((found) => {
        for (const g of group) {
          if (found?.[g.key]) { try { g.done(bytesOf(found[g.key])); continue; } catch { /* below */ } }
          void alone(g.key).then(g.done);
        }
      });
    }
  }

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

  const client = {
    /** The last answer for this list (a promise of it, or of null): shown while the next one comes. */
    lastNews: (tag, unread) => Promise.resolve(api.storage?.get(place(api, tag, unread))).then((v) => v ?? null).catch(() => null),
    async news(tag, unread, since) {
      const found = await call('GET', `/news?${query({ tag, unread: unread ? '1' : null, since: unread ? since : null, ui: api.i18n.locale })}`);
      try {
        const text = JSON.stringify(found);
        if (text.length < KEPT_MOST) void Promise.resolve(api.storage?.set(place(api, tag, unread), found)).catch(() => {});
      } catch { /* nothing kept */ }
      return found;
    },
    count: () => call('GET', '/count'),
    setLanguage: (choice) => call('POST', '/language', { choice, ui: api.i18n.locale }),
    mark: (urls, read) => call('POST', '/read', { urls, read }),
    markAll: (tag) => call('POST', '/read', { all: true, tag }),
    feed: (id) => call('GET', `/feed?${query({ id })}`),
    setFeed: (values) => call('POST', '/feed', values),
    refresh: () => call('POST', '/refresh', {}),
    exportSources: () => call('GET', '/opml'),
    importSources: (opml) => call('POST', '/opml', { opml }),
    sources: () => call('GET', '/sources'),
    /** A piece of an episode's sound: { bytes, total, type }. */
    async audio(entry, from, to) {
      const res = await call('GET', `/news/audio?${query({ entry })}`, undefined, true, { Range: `bytes=${from}-${to}` }, true);
      const header = (name) => Object.entries(res.headers ?? {}).find(([k]) => k.toLowerCase() === name)?.[1];
      const bytes = res.body instanceof Uint8Array ? res.body : new Uint8Array(res.body ?? new ArrayBuffer(0));
      return { bytes, total: Number(/\/(\d+)$/.exec(String(header('content-range') ?? ''))?.[1]) || bytes.byteLength, type: String(header('content-type') ?? 'audio/mpeg').split(';')[0] };
    },
    article: (url, original, translate) => call('GET', `/article?${query({ url, original: original ? '1' : null, translate: translate ? '1' : null })}`),
    addTag: (name) => call('POST', '/tags', { name }),
    removeTag: (name) => call('DELETE', `/tags?${query({ name })}`),
    addSource: (url, theme, selector) => call('POST', '/sources', { url, theme, selector }),
    removeSource: (source) => call('DELETE', `/sources?${query({ feed: source.feed, page: source.page })}`),
    offer: (feed, action) => call('POST', '/offers', { feed, action }),
    picture(key) {
      if (!pictures.has(key)) {
        pictures.set(key, new Promise((done) => {
          asked.push({ key, done });
          if (!flushing) flushing = setTimeout(flush, BATCH_WAIT);
        }).then((bytes) => (bytes ? URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })) : (pictures.delete(key), null))));
      }
      return pictures.get(key);
    },
    /** A picture's bytes (a JPEG), or null: the one shown, fetched again from its blob: URL. */
    async pictureBytes(key) {
      const shown = await client.picture(key);
      return shown ? new Uint8Array(await (await fetch(shown)).arrayBuffer()) : null;
    },
  };
  return client;
}
