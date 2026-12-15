// The folder tree of the left menu (SPEC F11), without React: which folders are
// open, the rows to draw, and keyboard moves between them.

import { parentPath } from './paths.js';

export const BRANCH_LIMIT = 200;

/** '/a/b/c' -> ['/', '/a', '/a/b', '/a/b/c'] */
export function ancestors(path) {
  const parts = String(path || '/').split('/').filter(Boolean);
  const out = ['/'];
  for (let i = 0; i < parts.length; i++) out.push('/' + parts.slice(0, i + 1).join('/'));
  return out;
}

/**
 * The folder to highlight for a place: the target if the tree knows it as a
 * folder (or it's Home), else its parent (a file is selected or being edited).
 */
export function currentFolder(target, branches) {
  const p = target || '/';
  if (p === '/') return '/';
  const siblings = branches.get(parentPath(p))?.folders;
  if (siblings?.some((f) => f.path === p)) return p;
  if (branches.has(p)) return p;
  return siblings ? parentPath(p) : p;
}

/**
 * The rows to draw, depth first: { path, name, level, open, hasChildren, status }
 * for folders, plus { more: folderPath, level } after a branch cut at the limit
 * and { error: folderPath, level } for a branch that failed to load.
 * `branches`: Map path -> { status: 'loading'|'ok'|'error', folders: [{path,name}] }.
 */
export function visibleRows(branches, expanded, root = '/', level = 1) {
  const rows = [];
  const branch = branches.get(root);
  if (!branch) return rows;
  if (branch.status === 'error') { rows.push({ error: root, level }); return rows; }
  const folders = branch.folders || [];
  for (const f of folders.slice(0, BRANCH_LIMIT)) {
    const sub = branches.get(f.path);
    const open = expanded.has(f.path);
    // Unknown until loaded: show a chevron; known empty: none.
    const hasChildren = !sub || sub.status !== 'ok' || sub.folders.length > 0;
    rows.push({ path: f.path, name: f.name, level, open, hasChildren, status: sub?.status ?? null });
    if (open) rows.push(...visibleRows(branches, expanded, f.path, level + 1));
  }
  if (folders.length > BRANCH_LIMIT) rows.push({ more: root, level });
  return rows;
}

/**
 * A key in the tree: what to do. Returns { focus } to move, { toggle } to open
 * or close a folder, { open } to show it on the right, or null.
 */
export function treeKey(key, rows, index) {
  const row = rows[index];
  if (!row) return null;
  if (key === 'ArrowDown') return index + 1 < rows.length ? { focus: index + 1 } : null;
  if (key === 'ArrowUp') return index > 0 ? { focus: index - 1 } : null;
  if (key === 'Home') return { focus: 0 };
  if (key === 'End') return { focus: rows.length - 1 };
  if (!row.path) return key === 'Enter' && row.more ? { open: row.more } : null;
  if (key === 'Enter') return { open: row.path };
  if (key === 'ArrowRight') {
    if (row.hasChildren && !row.open) return { toggle: row.path };
    if (row.open && rows[index + 1]?.level > row.level) return { focus: index + 1 };
    return null;
  }
  if (key === 'ArrowLeft') {
    if (row.open) return { toggle: row.path };
    for (let i = index - 1; i >= 0; i--) if (rows[i].level < row.level && rows[i].path) return { focus: i };
    return { focus: -1 }; // Home, above the tree
  }
  return null;
}
