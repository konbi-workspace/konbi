// konbi: where a plugin page goes. There is one bar for everything; a page with
// `workspace: 'secu'` (the vault) sits at its bottom, by Settings. 'news' and 'talk' are
// accepted from plugins written for the former sides and change nothing.

export const SIDES = ['core', 'secu', 'news', 'talk'] as const;
export type Workspace = (typeof SIDES)[number];

export function isSide(value: unknown): value is Workspace {
  return typeof value === 'string' && (SIDES as readonly string[]).includes(value);
}

export function workspaceOf(entry: { workspace?: unknown }): Workspace {
  return isSide(entry.workspace) ? entry.workspace : 'core';
}
