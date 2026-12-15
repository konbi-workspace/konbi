// What the person folded or unfolded in Drive's menu, kept with the account
// (api.storage, synced between devices) so the menu comes back as they left it.

export const MENU_OPEN_KEY = 'menuOpen';
export const MENU_TREE_KEY = 'menuTree';
export const MENU_SECTIONS = ['files', 'shared', 'network', 'links', 'tags'];
const TREE_MAX = 50;  // each open folder is listed when the menu shows

/** Every section unfolded, overridden by what was kept; anything else is ignored. */
export function readSections(kept) {
  const open = Object.fromEntries(MENU_SECTIONS.map((s) => [s, true]));
  if (kept && typeof kept === 'object') for (const s of MENU_SECTIONS) if (typeof kept[s] === 'boolean') open[s] = kept[s];
  return open;
}

/** The kept open folders: absolute paths only, at most TREE_MAX. */
export function readTree(kept) {
  if (!Array.isArray(kept)) return [];
  return kept.filter((p) => typeof p === 'string' && p.startsWith('/') && p !== '/').slice(0, TREE_MAX);
}

export function treeToKeep(expanded) {
  return [...expanded].slice(-TREE_MAX);
}

export async function loadMenu(api) {
  const get = (k) => Promise.resolve(api?.storage?.get(k)).catch(() => null);
  const [sections, tree] = await Promise.all([get(MENU_OPEN_KEY), get(MENU_TREE_KEY)]);
  return { sections: readSections(sections), tree: readTree(tree) };
}

export function keep(api, key, value) {
  void Promise.resolve(api?.storage?.set(key, value, { sync: true })).catch(() => {});
}
