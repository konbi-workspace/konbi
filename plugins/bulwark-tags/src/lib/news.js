// Feed's tags are the themes of one's sources; its articles carry them. Read with a key of the
// Tags app's own ("tags/news").

const CREDENTIAL = 'news';

async function get(api, query = '') {
  const a = (await api.proxy.accounts()).find((x) => x.credentialId === CREDENTIAL && x.connected);
  if (!a?.origin) return null;
  const res = await api.proxy.fetch(CREDENTIAL, `${String(a.origin).replace(/\/+$/, '')}/news${query}`, { method: 'GET', responseType: 'text' });
  if (!res || res.proxyError || res.status >= 300) return null;
  return JSON.parse(res.body || '{}');
}

const same = (a, b) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

export const feedTags = async (api) => (await get(api))?.tags?.map((x) => x.name) ?? [];

export async function articlesOf(api, tag) {
  const all = await get(api);
  const name = all?.tags?.map((x) => x.name).find((n) => same(n, tag.name));
  if (!name) return [];
  const found = await get(api, `?tag=${encodeURIComponent(name)}`);
  return [...(found?.top ?? []), ...(found?.items ?? [])].slice(0, 50)
    .map((x) => ({ url: x.url, title: x.title, source: x.source, at: x.at * 1000, theme: name }));
}

/** Feed's address of an article, below /apps/news (bulwark-news lib/route.js). */
export function articlePath(article) {
  const packed = btoa(String.fromCharCode(...new TextEncoder().encode(article.url))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `tag/${article.theme.replaceAll('/', '~2F')}/read/${packed}`;
}
