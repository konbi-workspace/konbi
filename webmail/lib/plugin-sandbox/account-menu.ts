// konbi: entries plugins put in the account menu (the avatar at the foot of the app rail and
// at the end of phone headers), declared as data with `api.ui.setAccountMenu` and drawn by
// the webmail. A press goes to the plugin's background instance as its
// `onAccountMenu({ id })` hook. For what is about oneself in an app, such as a status in Chat.

export type AccountMenuDot = 'online' | 'away' | 'busy' | 'offline';

export interface AccountMenuItem {
  id: string;
  label: string;
  note?: string;
  /** What leads the entry: an emoji, a coloured dot, or a host icon by name. */
  emoji?: string;
  dot?: AccountMenuDot;
  icon?: string;
  /** Given (true or false), the entry is one choice of several, ticked or not. */
  checked?: boolean;
  disabled?: boolean;
}

export interface AccountMenu {
  title?: string;
  /** A dot on the account's avatar, and what it means, shown on hover and read out. */
  presence?: { dot: AccountMenuDot; label: string };
  items: AccountMenuItem[];
}

export interface RegisteredAccountMenu extends AccountMenu {
  pluginId: string;
}

export const MAX_ACCOUNT_MENU_ITEMS = 10;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const ICON_RE = /^[A-Za-z0-9-]{1,40}$/;
const DOTS: readonly string[] = ['online', 'away', 'busy', 'offline'];

function text(value: unknown, most: number, where: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > most) throw new Error(`${where} must be text (1 to ${most} characters)`);
  return value.trim();
}

function dotOf(value: unknown, where: string): AccountMenuDot {
  if (typeof value !== 'string' || !DOTS.includes(value)) throw new Error(`${where} must be one of ${DOTS.join(', ')}`);
  return value as AccountMenuDot;
}

/** The menu a plugin handed over, with only its known parts; null takes it away. */
export function checkAccountMenu(value: unknown): AccountMenu | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('the account menu must be an object, or null');
  const menu = value as Record<string, unknown>;
  if (!Array.isArray(menu.items) || menu.items.length === 0 || menu.items.length > MAX_ACCOUNT_MENU_ITEMS) {
    throw new Error(`items must be a list of 1 to ${MAX_ACCOUNT_MENU_ITEMS}`);
  }
  const seen = new Set<string>();
  const items = menu.items.map((raw, i): AccountMenuItem => {
    if (!raw || typeof raw !== 'object') throw new Error(`items[${i}] must be an object`);
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== 'string' || !ID_RE.test(item.id)) throw new Error(`items[${i}].id must be lowercase letters, digits and hyphens`);
    if (seen.has(item.id)) throw new Error(`items[${i}].id is used twice`);
    seen.add(item.id);
    const out: AccountMenuItem = { id: item.id, label: text(item.label, 120, `items[${i}].label`) };
    if (item.note !== undefined) out.note = text(item.note, 200, `items[${i}].note`);
    if (item.emoji !== undefined) out.emoji = text(item.emoji, 16, `items[${i}].emoji`);
    if (item.dot !== undefined) out.dot = dotOf(item.dot, `items[${i}].dot`);
    if (item.icon !== undefined) {
      if (typeof item.icon !== 'string' || !ICON_RE.test(item.icon)) throw new Error(`items[${i}].icon is invalid`);
      out.icon = item.icon;
    }
    if (typeof item.checked === 'boolean') out.checked = item.checked;
    if (item.disabled === true) out.disabled = true;
    return out;
  });
  const out: AccountMenu = { items };
  if (menu.title !== undefined) out.title = text(menu.title, 40, 'title');
  if (menu.presence !== undefined) {
    const presence = (menu.presence ?? {}) as Record<string, unknown>;
    out.presence = { dot: dotOf(presence.dot, 'presence.dot'), label: text(presence.label, 200, 'presence.label') };
  }
  return out;
}

const byPlugin = new Map<string, RegisteredAccountMenu>();
const listeners = new Set<() => void>();
const NONE: RegisteredAccountMenu[] = [];
let snapshot: RegisteredAccountMenu[] = NONE;

function changed(): void {
  // By plugin id: plugins start in parallel, so the order they arrive in changes.
  snapshot = byPlugin.size ? [...byPlugin.values()].sort((a, b) => a.pluginId.localeCompare(b.pluginId)) : NONE;
  for (const listener of listeners) {
    try { listener(); } catch { /* ignore */ }
  }
}

export function subscribeAccountMenus(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Every plugin's menu. Stable between changes. */
export const allAccountMenus = (): RegisteredAccountMenu[] => snapshot;
export const noAccountMenus = (): RegisteredAccountMenu[] => NONE;

export function setAccountMenu(pluginId: string, menu: AccountMenu | null): void {
  if (menu) byPlugin.set(pluginId, { ...menu, pluginId });
  else if (!byPlugin.delete(pluginId)) return;
  changed();
}

export const clearAccountMenu = (pluginId: string): void => setAccountMenu(pluginId, null);

type Dispatcher = (pluginId: string, itemId: string) => Promise<void>;
let dispatcher: Dispatcher | null = null;

/** The loader says how a press reaches the plugin. */
export function setAccountMenuDispatcher(next: Dispatcher): void {
  dispatcher = next;
}

/** A press on an entry. Only an entry the plugin has shown reaches it. */
export function pressAccountMenu(pluginId: string, itemId: string): Promise<void> {
  const item = byPlugin.get(pluginId)?.items.find((i) => i.id === itemId);
  if (!item || item.disabled || !dispatcher) return Promise.resolve();
  return dispatcher(pluginId, itemId);
}

/** Test helper. */
export function resetAccountMenus(): void {
  byPlugin.clear();
  changed();
}
