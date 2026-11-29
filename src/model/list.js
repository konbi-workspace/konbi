// What the left menu and the search show. Plain functions over decrypted items.
import { TYPES } from './items.js';

export const VIEWS = Object.freeze(['all', 'favourites', 'login', 'card', 'identity', 'note', 'trash']);

/** Whether an item belongs to a view: one of VIEWS, "folder:<id>", "org:<id>" or "col:<id>". */
export function inView(item, view) {
  if (view === 'trash') return !!item.deletedDate;
  if (item.deletedDate) return false;
  if (view === 'all') return true;
  if (view === 'favourites') return item.favorite;
  if (view.startsWith('folder:')) return item.folderId === view.slice(7);
  if (view.startsWith('org:')) return item.organizationId === view.slice(4);
  if (view.startsWith('col:')) return (item.collectionIds ?? []).includes(view.slice(4));
  return item.type === TYPES[view];
}

/** The second line of a list row. Never a secret. */
export function subtitle(item) {
  if (item.login) return item.login.username || hostOf(item.login.uris?.[0]?.uri) || '';
  if (item.card) {
    const last = item.card.number ? `•••• ${item.card.number.replace(/\s+/g, '').slice(-4)}` : '';
    return [item.card.brand, last].filter(Boolean).join(' ');
  }
  if (item.identity) return [item.identity.firstName, item.identity.lastName].filter(Boolean).join(' ') || item.identity.email || '';
  return '';
}

export function hostOf(uri) {
  if (!uri) return '';
  try { return new URL(/^[a-z][a-z0-9+.-]*:/i.test(uri) ? uri : `https://${uri}`).host; } catch { return ''; }
}

/** The address to open for a login: web addresses only, never another scheme. */
export function webAddress(uri) {
  if (!uri) return null;
  const text = /^[a-z][a-z0-9+.-]*:/i.test(uri) ? uri : `https://${uri}`;
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

const folded = (value) => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Every word of the query in the name, user name, addresses or shown fields. */
export function matches(item, query) {
  const words = folded(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = folded([
    item.name, subtitle(item), ...(item.login?.uris ?? []).map((u) => u.uri),
    ...(item.fields ?? []).filter((f) => f.type === 0).map((f) => `${f.name} ${f.value}`),
  ].join(' '));
  return words.every((w) => text.includes(w));
}

export function shown(items, view, query, locale) {
  return items.filter((i) => inView(i, view) && matches(i, query))
    .sort((a, b) => a.name.localeCompare(b.name, locale, { sensitivity: 'base', numeric: true }));
}

export function counts(items) {
  const out = {};
  for (const view of VIEWS) out[view] = items.filter((i) => inView(i, view)).length;
  return out;
}
