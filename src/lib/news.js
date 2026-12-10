// news-service through Bulwark's proxy. Pictures come the same way: the browser asks no other site.
export const CREDENTIAL = 'service';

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

  async function call(method, path, body, binary = false) {
    if (!origin) {
      const list = await api.proxy.accounts();
      const found = (Array.isArray(list) ? list : []).find((a) => a.credentialId === CREDENTIAL);
      if (!found?.connected || !found.origin) throw new NewsError(403, 'unavailable');
      origin = String(found.origin).replace(/\/+$/, '');
    }
    const init = { method, headers: { accept: binary ? 'image/jpeg' : 'application/json' }, responseType: binary ? 'arraybuffer' : 'text' };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await api.proxy.fetch(CREDENTIAL, origin + path, init);
    if (!res || res.proxyError) throw new NewsError(0, res?.proxyError ?? 'unreachable');
    const ok = res.status >= 200 && res.status < 300;
    if (ok && binary) return res.body;
    let data = null;
    try { data = JSON.parse(typeof res.body === 'string' ? res.body : new TextDecoder().decode(res.body)); } catch { data = null; }
    if (!ok || !data) throw new NewsError(res.status, data?.error ?? 'unreachable');
    return data;
  }

  const query = (values) => Object.entries(values).filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

  return {
    news: (tag) => call('GET', `/news?${query({ tag })}`),
    sources: () => call('GET', '/sources'),
    addTag: (name) => call('POST', '/tags', { name }),
    removeTag: (name) => call('DELETE', `/tags?${query({ name })}`),
    addSource: (url, theme, selector) => call('POST', '/sources', { url, theme, selector }),
    removeSource: (source) => call('DELETE', `/sources?${query({ feed: source.feed, page: source.page })}`),
    offer: (feed, action) => call('POST', '/offers', { feed, action }),
    picture(key) {
      if (!pictures.has(key)) {
        pictures.set(key, call('GET', `/image/${key}`, undefined, true)
          .then((bytes) => URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })))
          .catch(() => { pictures.delete(key); return null; }));
      }
      return pictures.get(key);
    },
  };
}
