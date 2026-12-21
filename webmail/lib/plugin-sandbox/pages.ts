// Full pages plugins add to the app (`api.ui.setPages`): each gets an entry
// in the navigation rail and its own route, /apps/<pluginId>/<pageId>, where
// the plugin's `app-page` slot fills the content area. konbi: the page a plugin
// names after itself has the shorter route /apps/<pluginId>.

import { isSide, type Workspace } from '@/lib/workspaces';

export interface PluginPage {
  id: string;
  title: string;
  /** Name of a host icon (see components/icons). */
  icon?: string;
  /**
   * A count on the page's navigation entry, drawn like the mail's unread
   * count and honouring the user's unread-count style. 0 or none: no mark.
   */
  badge?: number;
  /**
   * konbi: keep the page's frame running, out of sight, when the user goes to another
   * app, so it is there as they left it. Its `app-page` slot then gets `active`: false
   * while out of sight, when it should mark nothing as read and may not move the tab.
   */
  keepAlive?: boolean;
  /**
   * konbi: the page takes files dragged in from the computer itself (Drive uploads them into the
   * folder in view). While it is on screen the file-drop overlay does not come up over it.
   */
  takesFiles?: boolean;
  /** konbi: the rail's side the page is on; CORE when absent (lib/workspaces.ts). */
  workspace?: Exclude<Workspace, 'core'>;
  /**
   * konbi: a page of the calendar (appointments): no entry in a bar or on Home, it is opened
   * from the calendar's sidebar and fills the calendar's content area.
   */
  calendar?: boolean;
  /**
   * konbi: a calendar page with no entry in the calendar's sidebar: it has its tile on Home
   * and keeps its address under /calendar. Only with `calendar`.
   */
  noMenu?: boolean;
  /**
   * konbi: a calendar page with no tile on Home or in the bar's settings: it only has its entry in
   * the calendar's sidebar, because another page of the plugin is already its app (Tags). Only with
   * `calendar`.
   */
  noTile?: boolean;
  /** konbi: on the Home page only, no entry in the rail or the phone bar (a new app's default). */
  homeOnly?: boolean;
  /**
   * konbi: in Home's Administration section, under the apps; nowhere else (no bar, no list of
   * apps). The plugin sets it only for the server's administrators.
   */
  admin?: boolean;
  /**
   * konbi: an administration page that is another site (a server's own console, which refuses
   * to be framed): its Home tile opens this https address in a new tab. Only with `admin`.
   */
  link?: string;
  /**
   * konbi: the keys the page answers to (its frame hears them, not the app), listed on
   * a tab of its own in the keyboard shortcuts help. `keys` as the app writes them,
   * alternatives apart with " / "; `label` already in the person's language.
   */
  shortcuts?: Array<{ keys: string; label: string }>;
}

export interface RegisteredPage extends PluginPage {
  pluginId: string;
  pluginName: string;
}

export const MAX_PAGES_PER_PLUGIN = 6;   // konbi: 3 upstream; Administration holds more
const MAX_PAGE_SHORTCUTS = 30;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const ICON_RE = /^[A-Za-z0-9-]{1,40}$/;

export function checkPages(value: unknown): PluginPage[] {
  if (!Array.isArray(value)) throw new Error('pages must be a list');
  if (value.length > MAX_PAGES_PER_PLUGIN) throw new Error(`At most ${MAX_PAGES_PER_PLUGIN} pages`);
  const seen = new Set<string>();
  return value.map((raw, i) => {
    if (!raw || typeof raw !== 'object') throw new Error(`pages[${i}] must be an object`);
    const p = raw as Record<string, unknown>;
    if (typeof p.id !== 'string' || !ID_RE.test(p.id)) throw new Error(`pages[${i}].id must be lowercase letters, digits and hyphens`);
    if (seen.has(p.id)) throw new Error(`pages[${i}].id is used twice`);
    seen.add(p.id);
    if (typeof p.title !== 'string' || !p.title.trim() || p.title.length > 40) throw new Error(`pages[${i}].title is required (max 40 characters)`);
    const out: PluginPage = { id: p.id, title: p.title.trim() };
    if (p.icon !== undefined) {
      if (typeof p.icon !== 'string' || !ICON_RE.test(p.icon)) throw new Error(`pages[${i}].icon is invalid`);
      out.icon = p.icon;
    }
    const badge = checkBadge(p.badge, `pages[${i}].badge`);
    if (badge) out.badge = badge;
    if (p.keepAlive !== undefined) {
      if (typeof p.keepAlive !== 'boolean') throw new Error(`pages[${i}].keepAlive must be true or false`);
      if (p.keepAlive) out.keepAlive = true;
    }
    if (p.takesFiles !== undefined) {
      if (typeof p.takesFiles !== 'boolean') throw new Error(`pages[${i}].takesFiles must be true or false`);
      if (p.takesFiles) out.takesFiles = true;
    }
    if (p.workspace !== undefined) {
      if (!isSide(p.workspace)) throw new Error(`pages[${i}].workspace must be core, secu or news`);
      if (p.workspace !== 'core') out.workspace = p.workspace;
    }
    if (p.calendar !== undefined) {
      if (typeof p.calendar !== 'boolean') throw new Error(`pages[${i}].calendar must be true or false`);
      if (p.calendar) out.calendar = true;
    }
    if (p.noMenu !== undefined) {
      if (typeof p.noMenu !== 'boolean') throw new Error(`pages[${i}].noMenu must be true or false`);
      if (p.noMenu && out.calendar) out.noMenu = true;
    }
    if (p.noTile !== undefined) {
      if (typeof p.noTile !== 'boolean') throw new Error(`pages[${i}].noTile must be true or false`);
      if (p.noTile && out.calendar) out.noTile = true;
    }
    if (p.homeOnly !== undefined) {
      if (typeof p.homeOnly !== 'boolean') throw new Error(`pages[${i}].homeOnly must be true or false`);
      if (p.homeOnly) out.homeOnly = true;
    }
    if (p.admin !== undefined) {
      if (typeof p.admin !== 'boolean') throw new Error(`pages[${i}].admin must be true or false`);
      if (p.admin) { out.admin = true; out.homeOnly = true; }
    }
    if (p.link !== undefined) {
      let url: URL | null = null;
      try { url = typeof p.link === 'string' && p.link.length <= 300 ? new URL(p.link) : null; } catch { url = null; }
      if (!out.admin || !url || url.protocol !== 'https:') throw new Error(`pages[${i}].link must be an https address, on an admin page`);
      out.link = url.href;
    }
    if (p.shortcuts !== undefined) {
      const text = (v: unknown, max: number): v is string => typeof v === 'string' && !!v.trim() && v.length <= max;
      if (!Array.isArray(p.shortcuts) || p.shortcuts.length > MAX_PAGE_SHORTCUTS) throw new Error(`pages[${i}].shortcuts must be a list of at most ${MAX_PAGE_SHORTCUTS}`);
      out.shortcuts = p.shortcuts.map((s: { keys?: unknown; label?: unknown } | null) => {
        if (!text(s?.keys, 30) || !text(s?.label, 100)) throw new Error(`pages[${i}].shortcuts need keys (max 30 characters) and a label (max 100)`);
        return { keys: s.keys.trim(), label: s.label.trim() };
      });
    }
    return out;
  });
}

/** A page's count: a whole number from 0, or null / undefined for none. */
export function checkBadge(value: unknown, name = 'badge'): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be a whole number from 0, or null`);
  }
  return value || undefined;
}

const byPlugin = new Map<string, RegisteredPage[]>();
const listeners = new Set<() => void>();
let snapshot: RegisteredPage[] | null = null;

function changed(): void {
  snapshot = null;
  for (const l of listeners) {
    try { l(); } catch { /* ignore */ }
  }
}

export function subscribePages(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setPluginPages(pluginId: string, pluginName: string, pages: PluginPage[]): void {
  if (pages.length === 0) byPlugin.delete(pluginId);
  else byPlugin.set(pluginId, pages.map((p) => ({ ...p, pluginId, pluginName })));
  changed();
}

/**
 * Changes the count on one of the plugin's pages (`api.ui.setPageBadge`)
 * without declaring its pages again. null or 0 removes it.
 */
export function setPluginPageBadge(pluginId: string, pageId: unknown, badge: unknown): void {
  const pages = byPlugin.get(pluginId);
  const index = pages?.findIndex((p) => p.id === pageId) ?? -1;
  if (!pages || index < 0) throw new Error(`ui.setPageBadge: "${String(pageId)}" is not a page of this plugin`);
  const next = checkBadge(badge);
  const page = pages[index];
  if (page.badge === next) return;
  const { badge: _old, ...rest } = page;
  const updated: RegisteredPage = next ? { ...rest, badge: next } : rest;
  byPlugin.set(pluginId, pages.map((p, i) => (i === index ? updated : p)));
  changed();
}

export function clearPluginPages(pluginId: string): void {
  if (byPlugin.delete(pluginId)) changed();
}

let pluginOrder: string[] = [];

/**
 * The installed plugins' order. Plugins activate in parallel inside their sandboxes,
 * so setPages calls arrive in any order; pages follow this list instead.
 */
export function setPluginPageOrder(ids: string[]): void {
  pluginOrder = [...ids];
  changed();
}

/** Every page, plugins in install order. Stable between changes. */
export function allPages(): RegisteredPage[] {
  if (snapshot) return snapshot;
  const rank = (id: string) => { const i = pluginOrder.indexOf(id); return i < 0 ? pluginOrder.length : i; };
  snapshot = [...byPlugin.entries()]
    .map(([id, pages], i) => ({ r: rank(id), i, pages }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .flatMap((x) => x.pages);
  return snapshot;
}

export function findPage(pluginId: string, pageId: string): RegisteredPage | null {
  return byPlugin.get(pluginId)?.find((p) => p.id === pageId) ?? null;
}

/**
 * konbi: which page the segments after `/apps` name, and the path below it. A second
 * segment that is one of the plugin's pages names it (so the long address of the page
 * named after the plugin still works); anything else is a path of that page.
 */
export function resolvePage(segments: string[]): { pluginId: string; pageId: string; path: string[] } {
  const [pluginId = '', second, ...rest] = segments;
  if (second !== undefined && (second === pluginId || findPage(pluginId, second))) return { pluginId, pageId: second, path: rest };
  if (second === undefined || findPage(pluginId, pluginId)) return { pluginId, pageId: pluginId, path: segments.slice(1) };
  return { pluginId, pageId: second, path: rest };
}

/** konbi: the in-app route of a plugin's page and the segments below it (not yet encoded). */
export function pagePath(pluginId: string, pageId: string, path: string[] = []): string {
  // The short route, unless the path starts like a page's id and would be read as one.
  const short = pageId === pluginId && !(path.length > 0 && (path[0] === pluginId || findPage(pluginId, path[0])));
  return ['/apps', ...[pluginId, ...(short ? [] : [pageId]), ...path].map(encodeURIComponent)].join('/');
}

/** Test helper. */
export function resetPages(): void {
  byPlugin.clear();
  changed();
}

/** konbi: does the page at this address (the app's path, or the browser's) take dropped files itself? */
export function pageTakesFiles(pathname: string): boolean {
  const parts = pathname.split('/').filter(Boolean);
  const at = parts.indexOf('apps');
  if (at < 0 || at === parts.length - 1) return false;
  const { pluginId, pageId } = resolvePage(parts.slice(at + 1));
  return findPage(pluginId, pageId)?.takesFiles === true;
}
