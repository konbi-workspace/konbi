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
