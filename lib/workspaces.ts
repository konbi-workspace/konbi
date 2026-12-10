// konbi: the rail's sides. CORE is the webmail as it is; SECU holds the apps of the security
// extension (the vault). A plugin page says it belongs to SECU with `workspace: 'secu'`;
// anything else is CORE. With nothing on SECU there is one side and no list to choose from.

export const SIDES = ['core', 'secu'] as const;
export type Workspace = (typeof SIDES)[number];

export const SIDE_NAMES: Record<Workspace, string> = { core: 'CORE', secu: 'SECU' };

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
