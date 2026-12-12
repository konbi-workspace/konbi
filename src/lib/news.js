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

// What was last shown is kept in the browser, so that the page has something to show at once
// while the server answers (and the pictures too, in the browser's cache).
const STORE = 'konbi-feed:news:';
const SHELF = 'konbi-feed-pictures';
const SHELF_MAX = 800;
const place = (api, tag, unread) => `${STORE}${api.i18n.locale || ''}:${tag ?? ''}:${unread ? 1 : 0}`;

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

  // A picture already seen comes from the browser's own cache (the server's pictures never change under their key).
  const shelfRequest = (key) => new Request(`${location.origin}/__feed-picture/${key}`);
  async function shelved(key) {
    try { const hit = await (await caches.open(SHELF)).match(shelfRequest(key)); return hit ? await hit.blob() : null; } catch { return null; }
  }
  async function shelve(key, bytes) {
    try {
      const shelf = await caches.open(SHELF);
      await shelf.put(shelfRequest(key), new Response(bytes, { headers: { 'content-type': 'image/jpeg' } }));
      const kept = await shelf.keys();
      for (const old of kept.slice(0, Math.max(0, kept.length - SHELF_MAX))) await shelf.delete(old);
    } catch { /* no cache here */ }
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

  return {
    /** The last answer for this list, or null: shown while the next one comes. */
    lastNews(tag, unread) {
      try { return JSON.parse(localStorage.getItem(place(api, tag, unread)) || 'null'); } catch { return null; }
    },
    async news(tag, unread, since) {
      const found = await call('GET', `/news?${query({ tag, unread: unread ? '1' : null, since: unread ? since : null, ui: api.i18n.locale })}`);
      try { localStorage.setItem(place(api, tag, unread), JSON.stringify(found)); } catch { /* full or private: no cache */ }
      return found;
    },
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
    picture(key) {
      if (!pictures.has(key)) {
        const where = `/image/${key}`;
        pictures.set(key, shelved(key)
          .then((kept) => kept ?? inTurn(() => call('GET', where, undefined, true)).then((bytes) => { void shelve(key, bytes); return new Blob([bytes], { type: 'image/jpeg' }); }))
          .then((blob) => URL.createObjectURL(blob))
          .catch(() => { pictures.delete(key); return null; }));
      }
      return pictures.get(key);
    },
  };
}
