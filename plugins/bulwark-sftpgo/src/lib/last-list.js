// The last listing of the folder shown, kept on this device (api.storage, not synced), so a full
// reload (F5) draws the rows at once and lists again behind them. Only the one folder, capped.

export const LAST_LIST_KEY = 'lastList';
const MAX_ENTRIES = 400;

const ok = (e) => e && typeof e.name === 'string' && typeof e.path === 'string' && typeof e.isDir === 'boolean';

/** Keep `entries` as the last listing of `path`. Never throws. */
export function rememberList(api, path, entries) {
  if (!Array.isArray(entries) || entries.length > MAX_ENTRIES) return;
  Promise.resolve(api?.storage?.set(LAST_LIST_KEY, { path, entries })).catch(() => {});
}

/** The kept entries when they are of `path`, else null. */
export async function recallList(api, path) {
  try {
    const kept = await api?.storage?.get(LAST_LIST_KEY);
    return kept?.path === path && Array.isArray(kept.entries) && kept.entries.every(ok) ? kept.entries : null;
  } catch {
    return null;
  }
}

export const LAST_TREE_KEY = 'lastTree';
const MAX_BRANCHES = 40;
const MAX_FOLDERS = 800;

/** Keep the menu's loaded branches ([path, folders]). Never throws. */
export function keepBranches(api, branches) {
  let total = 0;
  const kept = [];
  for (const [path, folders] of branches.slice(0, MAX_BRANCHES)) {
    total += folders.length;
    if (total > MAX_FOLDERS) break;
    kept.push([path, folders]);
  }
  if (kept.length) Promise.resolve(api?.storage?.set(LAST_TREE_KEY, kept)).catch(() => {});
}

/** The kept branches as [path, folders], or []. */
export async function recallBranches(api) {
  try {
    const kept = await api?.storage?.get(LAST_TREE_KEY);
    if (!Array.isArray(kept)) return [];
    return kept.filter((b) => Array.isArray(b) && typeof b[0] === 'string' && Array.isArray(b[1]) && b[1].every((f) => f && typeof f.path === 'string' && typeof f.name === 'string'));
  } catch {
    return [];
  }
}
