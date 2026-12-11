// The quick switcher (Chatto's feature record 015): what it offers and in which order.
import { tr } from './i18n.js';
export const MOST_RECENT = 15;
const MOST = 30;                                          // of one section, while typing

/** How well `wanted` (lower case) names `text`: 0 not at all. */
export function score(text, wanted) {
  const value = String(text ?? '').toLocaleLowerCase();
  if (!wanted) return 1;
  if (value === wanted) return 100;
  if (value.startsWith(wanted)) return 80;
  if (value.split(/[\s\-_.@#]+/).some((word) => word.startsWith(wanted))) return 70;
  if (value.includes(wanted)) return 60;
  // The letters in their order, as in "gnrl" for "general".
  let at = 0;
  for (const letter of wanted) { at = value.indexOf(letter, at) + 1; if (!at) return 0; }
  return 30;
}

/**
 * rows: every conversation of the menu's; people: others known, without a direct message
 * of their own. Returns items { id, kind, label, detail, path | person }.
 */
export function catalogue({ rows = [], people = [] }) {
  return [
    { id: 'page notifications', kind: 'page', label: tr('Notifications'), detail: '', path: 'notifications' },
    { id: 'page threads', kind: 'page', label: tr('Threads'), detail: '', path: 'threads' },
    { id: 'page settings', kind: 'page', label: tr('Settings'), detail: '', path: 'settings' },
    ...rows.map((r) => ({
      id: `room ${r.id}`, kind: r.kind === 'dm' ? 'dm' : 'room', label: r.name, row: r,
      detail: r.kind === 'dm' ? r.members.map((m) => m.login).join(' ') : r.description ?? '',
    })),
    ...people.map((p) => ({ id: `person ${p.id}`, kind: 'person', label: p.displayName || p.login, detail: p.login, person: p })),
  ];
}

const KINDS = [['page', tr('Pages')], ['room', tr('Rooms')], ['dm', tr('Direct messages')]];
const byName = (a, b) => a.label.localeCompare(b.label);

/**
 * [{ label, items }] for what is typed. Nothing typed: the places open lately, then all by
 * kind. "#" keeps rooms only. Names count for more than their details, and a place open
 * lately for more than another as good.
 */
export function ranked(items, query, recent = []) {
  const rooms = query.startsWith('#');
  const wanted = query.replace(/^#/, '').trim().toLocaleLowerCase();
  const pool = rooms ? items.filter((i) => i.kind === 'room') : items;
  if (!wanted) {
    const lately = recent.map((id) => pool.find((i) => i.id === id)).filter(Boolean);
    const used = new Set(lately.map((i) => i.id));
    return [{ label: tr('Recent'), items: lately }, ...KINDS.map(([kind, label]) => ({ label, items: pool.filter((i) => i.kind === kind && !used.has(i.id)).sort(byName) }))]
      .filter((s) => s.items.length);
  }
  const found = pool.map((item) => {
    // A description holds too many letters for them to count when only in order.
    const detail = score(item.detail, wanted);
    const points = Math.max(score(item.label, wanted), detail >= 60 ? detail / 2 : 0);
    return { item, points: points && points + (recent.includes(item.id) ? 15 : 0) };
  }).filter((f) => f.points).sort((a, b) => b.points - a.points || byName(a.item, b.item));
  const part = (people) => found.filter((f) => (f.item.kind === 'person') === people).slice(0, MOST).map((f) => f.item);
  return [{ label: tr('Places'), items: part(false) }, { label: tr('People'), items: part(true) }].filter((s) => s.items.length);
}

/** The places open lately, newest first, kept in this browser. */
export function recents(storage, viewerId) {
  const key = `recent:${viewerId}`;
  let list = [];
  const ready = Promise.resolve(storage?.get(key)).then((value) => { if (Array.isArray(value)) list = [...new Set([...list, ...value])].slice(0, MOST_RECENT); }).catch(() => {});
  return {
    ready,
    all: () => list,
    add(id) {
      ready.then(() => {
        list = [id, ...list.filter((i) => i !== id)].slice(0, MOST_RECENT);
        Promise.resolve(storage?.set(key, list)).catch(() => {});
      });
    },
  };
}
