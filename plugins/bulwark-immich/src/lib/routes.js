// Photos' places, all under one page (/apps/photos/photos/...):
//   ''               timeline            'favorites' 'archive' 'trash'
//   'albums'         albums              'albums/<id>'   one album
//   'places'         places              'places/<city>' one city's photos
//   'people'         people              'people/<id>'   one person's photos
//   'search/<words>' what the pictures show (smart search)
//   'links'          my shared links     'apps'          phone app and tools

export const PAGE_ID = 'photos';
const SIMPLE = ['favorites', 'archive', 'trash', 'albums', 'places', 'people', 'search', 'links', 'apps', 'tags'];

export function parseRoute(path) {
  const p = String(path ?? '').replace(/^\/+|\/+$/g, '');
  if (!p) return { kind: 'photos' };
  const [first, ...rest] = p.split('/');
  const arg = rest.length ? decodeURIComponent(rest.join('/')) : null;
  if (!SIMPLE.includes(first)) return { kind: 'photos' };
  if (arg && ['albums', 'places', 'tags', 'people', 'search'].includes(first)) {
    return { kind: { albums: 'album', places: 'place', tags: 'tag', people: 'person', search: 'search' }[first], id: arg };
  }
  if (first === 'tags' || first === 'search') return { kind: 'photos' };
  return { kind: first };
}

export function routePath(kind, id) {
  if (kind === 'photos') return '';
  const base = { album: 'albums', place: 'places', tag: 'tags', person: 'people' }[kind] || kind;
  return id ? `${base}/${encodeURIComponent(id)}` : base;
}

export async function openRoute(api, kind, id) {
  try { return (await api.ui.openPage(PAGE_ID, routePath(kind, id))) !== false; } catch { return false; }
}

/** The routes drawn as a grid of photos. */
export const ASSET_VIEWS = ['photos', 'favorites', 'archive', 'trash', 'album', 'place', 'tag', 'person', 'search'];
