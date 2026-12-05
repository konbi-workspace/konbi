// The order of a folder's list (SPEC F26): folders first, then by name, size or date.

export const SORT_KEYS = ['name', 'modified', 'size'];
export const DEFAULT_SORT = { key: 'name', desc: false };
export const SORT_STORAGE = 'drive.sort';

export const validSort = (s) => (s && SORT_KEYS.includes(s.key) ? { key: s.key, desc: !!s.desc } : DEFAULT_SORT);

/** Choosing `key`: again flips the order; a new key starts the way one usually wants it. */
export const nextSort = (sort, key) => (sort.key === key ? { key, desc: !sort.desc } : { key, desc: key !== 'name' });

export function sortList(entries, sort, locale) {
  const collator = new Intl.Collator(locale || undefined, { numeric: true, sensitivity: 'base' });
  const byName = (a, b) => collator.compare(a.name, b.name);
  const value = (a, b) => (sort.key === 'name' ? byName(a, b) : (a[sort.key] || 0) - (b[sort.key] || 0));
  return [...entries].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    // A folder has no size: by name.
    if (a.isDir && sort.key === 'size') return byName(a, b);
    return value(a, b) * (sort.desc ? -1 : 1) || byName(a, b);
  });
}
