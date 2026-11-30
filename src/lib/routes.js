// Photos' places, all under one page (/apps/photos/photos/...):
//   ''               timeline            'favorites' 'archive' 'trash'
//   'albums'         albums              'albums/<id>'   one album
//   'people'         people              'people/<id>'   one person's photos
//   'places'         places              'places/<city>' one city's photos
//   'search/<text>'  search results      'links'         my shared links
//   'apps'           phone app and tools

export const PAGE_ID = 'photos';
const SIMPLE = ['favorites', 'archive', 'trash', 'albums', 'people', 'places', 'links', 'search', 'apps'];

export function parseRoute(path) {
  const p = String(path ?? '').replace(/^\/+|\/+$/g, '');
  if (!p) return { kind: 'photos' };
  const [first, ...rest] = p.split('/');
  const arg = rest.length ? decodeURIComponent(rest.join('/')) : null;
  if (!SIMPLE.includes(first)) return { kind: 'photos' };
  if (arg && ['albums', 'people', 'places', 'search'].includes(first)) {
    return { kind: { albums: 'album', people: 'person', places: 'place', search: 'search' }[first], id: arg };
  }
  return { kind: first };
}

export function routePath(kind, id) {
  if (kind === 'photos') return '';
  const base = { album: 'albums', person: 'people', place: 'places', search: 'search' }[kind] || kind;
  return id ? `${base}/${encodeURIComponent(id)}` : base;
}

export async function openRoute(api, kind, id) {
  try { return (await api.ui.openPage(PAGE_ID, routePath(kind, id))) !== false; } catch { return false; }
}

/** The menu's rows: People only where the server looks for faces. */
export function visibleNav(rows, faces) {
  return rows.filter((row) => faces || row?.kind !== 'people');
}
