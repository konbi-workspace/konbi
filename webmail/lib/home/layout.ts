// konbi: what the person chose for the app bar and the Home page (the `homeLayout` setting,
// synced with their account). App ids: calendar, tasks, contacts, or <pluginId>/<pageId>.

export interface HomeLayout {
  /** The phone bar's apps, in order, besides Mail and Home; empty: the default. */
  phone: string[];
  /** Apps left out of the computer's rail (they stay on Home). */
  hidden: string[];
  /** Open on Home rather than Mail. */
  start: boolean;
}

/** Mail and Home are always there; this many others fit a phone's bar. */
export const MAX_PHONE_APPS = 5;

/** Never in a bar, on a phone or a computer: reached from Home only. */
export const HOME_ONLY: string[] = [];

/** Not in a phone's bar unless chosen. */
const BEHIND_HOME = ['contacts', 'tasks', 'vault/vault', 'chat/meetings', 'chat/memos'];

export const DEFAULT_HOME_LAYOUT: HomeLayout = { phone: [], hidden: [], start: false };

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** The stored value, whatever a sync or an older build left in it. */
export function homeLayoutOf(value: unknown): HomeLayout {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    phone: strings(v.phone),
    hidden: strings(v.hidden),
    start: v.start === true,
  };
}

/** The phone bar's apps among those there are, in the bar's order. */
export function phoneApps(layout: HomeLayout, available: string[]): string[] {
  const chosen = layout.phone.filter((id) => available.includes(id));
  if (layout.phone.length > 0) return chosen.slice(0, MAX_PHONE_APPS);
  return available.filter((id) => !BEHIND_HOME.includes(id)).slice(0, MAX_PHONE_APPS);
}
