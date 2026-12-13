// konbi: one header on a phone. The shell's header over a plugin's page takes the view's
// title and a menu button from the page (`api.ui.setPhoneHeader`), so that the page draws
// no header of its own. A press of the button reaches the page as its `menuTick` prop.

export interface PhoneHeaderItem { id: string; label: string; icon: string; danger: boolean; separated: boolean }
export interface PhoneHeaderState {
  title: string;
  note: string;
  /** The button before the title: the page's menu, back, or none. */
  lead: 'menu' | 'back' | 'none';
  /** The page's buttons, shown before ⋮. */
  buttons: PhoneHeaderItem[];
  /** A title too long for its room goes round instead of being cut. */
  scroll: boolean;
  /** The page's own entries in the header's ⋮. */
  items: PhoneHeaderItem[];
  /** Presses of the menu button. */
  menu: number;
  /** The last press of back (id "back") or of an entry, counted. */
  press: { n: number; id: string };
}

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

const readItems = (value: unknown, most: number): PhoneHeaderItem[] => (Array.isArray(value) ? value.slice(0, most) : []).flatMap((raw: unknown) => {
  const item = (raw ?? {}) as Record<string, unknown>;
  return typeof item.id === 'string' && typeof item.label === 'string'
    ? [{ id: item.id.slice(0, 64), label: item.label.slice(0, 100), icon: typeof item.icon === 'string' ? item.icon.slice(0, 40) : '', danger: item.danger === true, separated: item.separated === true }]
    : [];
});

/** `value`: {title, note?, lead?, scroll?, buttons?, items?}, or null. Answers whether the shell shows it, on this screen. */
export function setPhoneHeader(pluginId: string, value: unknown): boolean {
  if (value === null || value === undefined) { clearPhoneHeader(pluginId); return false; }
  const v = value as Record<string, unknown>;
  if (typeof v !== 'object' || typeof v.title !== 'string') throw new Error('setPhoneHeader: expected { title, note? } or null');
  if (typeof window === 'undefined' || window.self !== window.top || !window.matchMedia(PHONE).matches) return false;
  const before = states.get(pluginId);
  states.set(pluginId, {
    title: v.title.slice(0, 300), note: typeof v.note === 'string' ? v.note.slice(0, 60) : '',
    lead: v.lead === 'back' || v.lead === 'none' ? v.lead : 'menu', scroll: v.scroll === true,
    buttons: readItems(v.buttons, 3), items: readItems(v.items, 40),
    menu: before?.menu ?? 0, press: before?.press ?? { n: 0, id: '' },
  });
  tell();
  return true;
}

export function pressPhoneMenu(pluginId: string): void {
  const state = states.get(pluginId);
  if (!state) return;
  states.set(pluginId, { ...state, menu: state.menu + 1 });
  tell();
}

/** Back, or one of the page's entries in ⋮. */
export function pressPhoneHeader(pluginId: string, id: string): void {
  const state = states.get(pluginId);
  if (!state) return;
  states.set(pluginId, { ...state, press: { n: state.press.n + 1, id } });
  tell();
}

export function clearPhoneHeader(pluginId?: string): void {
  if (pluginId) states.delete(pluginId); else states.clear();
  tell();
}
