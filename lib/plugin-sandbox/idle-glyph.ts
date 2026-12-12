// konbi: what a plugin shows where the notification bell sits, while nothing plays and
// nothing is unread (the weather): an icon and a short text, taking turns.

export interface IdleGlyph {
  pluginId: string;
  /** A named icon (components/icons/named.tsx). */
  icon: string;
  /** A few characters, such as "12°". */
  text: string;
  /** Said by the tooltip and to screen readers. */
  title: string;
  /** The plugin's page, where the phone bar's entry leads. */
  page: string;
}

let state: IdleGlyph | null = null;
const listeners = new Set<() => void>();

function set(next: IdleGlyph | null): void {
  state = next;
  for (const l of listeners) l();
}

export function idleGlyph(): IdleGlyph | null { return state; }
export function subscribeIdleGlyph(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setIdleGlyph(pluginId: string, value: unknown): void {
  if (value === null || value === undefined) { clearIdleGlyph(pluginId); return; }
  const v = value as Record<string, unknown>;
  if (typeof v !== 'object' || typeof v.icon !== 'string' || typeof v.text !== 'string' || typeof v.title !== 'string' || typeof v.page !== 'string') {
    throw new Error('setIdleGlyph: expected { icon, text, title, page } or null');
  }
  set({ pluginId, icon: v.icon.slice(0, 40), text: v.text.slice(0, 6), title: v.title.slice(0, 120), page: v.page.slice(0, 64) });
}

export function clearIdleGlyph(pluginId?: string): void {
  if (!state || (pluginId && state.pluginId !== pluginId)) return;
  set(null);
}
