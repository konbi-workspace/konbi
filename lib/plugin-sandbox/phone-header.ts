// konbi: one header on a phone. The shell's header over a plugin's page takes the view's
// title and a menu button from the page (`api.ui.setPhoneHeader`), so that the page draws
// no header of its own. A press of the button reaches the page as its `menuTick` prop.

export interface PhoneHeaderState { title: string; note: string; menu: number }

/** As useIsMobile: below this width the shell draws its header over a plugin's page. */
const PHONE = '(max-width: 767px)';

const states = new Map<string, PhoneHeaderState>();
const listeners = new Set<() => void>();
const tell = () => { for (const l of listeners) l(); };

export function phoneHeader(pluginId: string): PhoneHeaderState | null { return states.get(pluginId) ?? null; }
export function subscribePhoneHeader(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** `value`: {title, note?}, or null. Answers whether the shell shows it, on this screen. */
export function setPhoneHeader(pluginId: string, value: unknown): boolean {
  if (value === null || value === undefined) { clearPhoneHeader(pluginId); return false; }
  const v = value as Record<string, unknown>;
  if (typeof v !== 'object' || typeof v.title !== 'string') throw new Error('setPhoneHeader: expected { title, note? } or null');
  if (typeof window === 'undefined' || window.self !== window.top || !window.matchMedia(PHONE).matches) return false;
  states.set(pluginId, { title: v.title.slice(0, 200), note: typeof v.note === 'string' ? v.note.slice(0, 60) : '', menu: states.get(pluginId)?.menu ?? 0 });
  tell();
  return true;
}

export function pressPhoneMenu(pluginId: string): void {
  const state = states.get(pluginId);
  if (!state) return;
  states.set(pluginId, { ...state, menu: state.menu + 1 });
  tell();
}

export function clearPhoneHeader(pluginId?: string): void {
  if (pluginId) states.delete(pluginId); else states.clear();
  tell();
}
