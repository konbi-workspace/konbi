// konbi: the rail's sides. CORE is the webmail as it is; SECU holds the apps of the security
// extension (the vault); NEWS holds the News app; TALK holds chat, meetings and notes. A plugin page says which side it belongs to with
// `workspace: 'secu'`, `'news'` or `'talk'`; anything else is CORE. With CORE alone there is no list to choose from.

export const SIDES = ['core', 'secu', 'news', 'talk'] as const;
export type Workspace = (typeof SIDES)[number];

export const SIDE_NAMES: Record<Workspace, string> = { core: 'CORE', secu: 'SECU', news: 'NEWS', talk: 'TALK' };

export function isSide(value: unknown): value is Workspace {
  return typeof value === 'string' && (SIDES as readonly string[]).includes(value);
}

export function workspaceOf(entry: { workspace?: unknown }): Workspace {
  return isSide(entry.workspace) ? entry.workspace : 'core';
}

/** The sides that hold something, in the order of SIDES. CORE is always there. */
export function sidesPresent(entries: { workspace?: unknown }[]): Workspace[] {
  const present = new Set<Workspace>(['core']);
  for (const e of entries) present.add(workspaceOf(e));
  return SIDES.filter((s) => present.has(s));
}

/** The side the screen belongs to, or null where it belongs to neither (settings, admin). */
export function workspaceOnScreen(pathname: string, page: { workspace?: unknown } | undefined): Workspace | null {
  if (page) return workspaceOf(page);
  const root = pathname.split('/').filter(Boolean)[0];
  if (root === 'settings' || root === 'admin' || root === 'apps' || root === 'pro') return null;
  return 'core';
}
