// Where the page stands, as the path below /apps/news: "" (all the news), "tag/<name>" or
// "sources", then "read/<article>" while one is open. So Back closes the article, then returns
// to the list before.

const pack = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unpack = (text) => {
  try { return new TextDecoder().decode(Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))); } catch { return null; }
};
const plain = (text) => { try { return decodeURIComponent(text); } catch { return text; } };

export function parseRoute(path = '') {
  const parts = String(path).split('/').filter(Boolean);
  const at = { view: 'news', tag: null, selected: null };
  if (parts[0] === 'sources') at.view = 'sources';
  else if (parts[0] === 'tag' && parts[1]) at.tag = plain(parts[1]).replaceAll('~2F', '/');
  const read = parts.indexOf('read', at.tag === null ? 0 : 2);
  if (read >= 0 && parts[read + 1]) at.selected = unpack(parts[read + 1]);
  return at;
}

export function routePath({ view = 'news', tag = null, selected = null } = {}) {
  const parts = view === 'sources' ? ['sources'] : tag === null ? [] : ['tag', tag.replaceAll('/', '~2F')];
  if (selected && view === 'news') parts.push('read', pack(selected));
  return parts.join('/');
}
