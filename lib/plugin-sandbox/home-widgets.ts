// konbi: the widget a plugin puts on the Home page, declared as data with
// `api.ui.setHomeWidget` and drawn by the webmail: a title and a few rows, each opening a
// place in the plugin's own page. No frame of its own, so Home stays light on a phone.
// When Home opens, the plugin's `onHomeShown` hook asks it to bring the rows up to date.

export interface HomeWidgetRow { title: string; subtitle?: string; path?: string }

export interface HomeWidget {
  /** The plugin's page the rows open in; without one, its panel in Settings. */
  pageId?: string;
  title: string;
  icon?: string;
  rows: HomeWidgetRow[];
  /** Said when there is no row. */
  empty?: string;
}

export interface RegisteredHomeWidget extends HomeWidget { pluginId: string }

export const MAX_WIDGET_ROWS = 6;
const ICON_RE = /^[A-Za-z0-9-]{1,40}$/;
const PAGE_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;

function text(value: unknown, most: number, where: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${where} must be text`);
  return value.trim().slice(0, most);
}

export function checkHomeWidget(value: unknown): HomeWidget | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('the widget must be an object, or null');
  const w = value as Record<string, unknown>;
  if (w.pageId !== undefined && (typeof w.pageId !== 'string' || !PAGE_RE.test(w.pageId))) throw new Error('pageId must name one of the pages');
  if (!Array.isArray(w.rows)) throw new Error('rows must be a list');
  const rows = w.rows.slice(0, MAX_WIDGET_ROWS).map((raw, i): HomeWidgetRow => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const row: HomeWidgetRow = { title: text(r.title, 200, `rows[${i}].title`) };
    if (typeof r.subtitle === 'string' && r.subtitle.trim()) row.subtitle = r.subtitle.trim().slice(0, 200);
    if (typeof r.path === 'string' && r.path) row.path = r.path.slice(0, 2000);
    return row;
  });
  const out: HomeWidget = { ...(w.pageId ? { pageId: w.pageId as string } : {}), title: text(w.title, 40, 'title'), rows };
  if (w.icon !== undefined) {
    if (typeof w.icon !== 'string' || !ICON_RE.test(w.icon)) throw new Error('icon is invalid');
    out.icon = w.icon;
  }
  if (typeof w.empty === 'string' && w.empty.trim()) out.empty = w.empty.trim().slice(0, 120);
  return out;
}

const byPlugin = new Map<string, RegisteredHomeWidget>();
const listeners = new Set<() => void>();
const NONE: RegisteredHomeWidget[] = [];
let snapshot = NONE;

function changed(): void {
  snapshot = byPlugin.size ? [...byPlugin.values()].sort((a, b) => a.pluginId.localeCompare(b.pluginId)) : NONE;
  for (const listener of listeners) {
    try { listener(); } catch { /* ignore */ }
  }
}

export function subscribeHomeWidgets(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const allHomeWidgets = (): RegisteredHomeWidget[] => snapshot;
export const noHomeWidgets = (): RegisteredHomeWidget[] => NONE;

export function setHomeWidget(pluginId: string, widget: HomeWidget | null): void {
  if (widget) byPlugin.set(pluginId, { ...widget, pluginId });
  else if (!byPlugin.delete(pluginId)) return;
  changed();
}

let refresher: (() => void) | null = null;

/** The loader says how plugins hear that Home is on screen. */
export function setHomeRefresher(next: () => void): void {
  refresher = next;
}

export function refreshHomeWidgets(): void {
  refresher?.();
}
