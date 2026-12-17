// konbi: what a plugin counts in the app bar, where the notification bell is: down to an end
// (the Time app's focus) or up from a start (its stopwatch on a task). The plugin says the
// moments once (`api.ui.setCountdown`); the webmail counts by itself, so a plugin frame slowed
// down by the browser changes nothing.

export interface Countdown {
  pluginId: string;
  /** The plugin page a click goes to. */
  page: string;
  /** When each one ends, the next first, with where in the page it is. */
  ends: { at: number; path: string }[];
  /** Running stopwatches, the one to show first: the moment each counts up from. */
  since: { from: number; path: string }[];
}

export const MAX_COUNTDOWNS = 30;

let state: Countdown | null = null;
const listeners = new Set<() => void>();

function set(next: Countdown | null): void {
  state = next;
  for (const l of listeners) l();
}

export function countdown(): Countdown | null { return state; }
export function subscribeCountdown(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function moments<K extends 'at' | 'from'>(list: unknown[], key: K): ({ path: string } & Record<K, number>)[] {
  return list.slice(0, MAX_COUNTDOWNS).map((e) => {
    const at = (e as Record<string, unknown> | null)?.[key];
    const path = (e as { path?: unknown } | null)?.path ?? '';
    if (typeof at !== 'number' || !Number.isFinite(at) || typeof path !== 'string') throw new Error('setCountdown: each entry needs a time and a path');
    return { [key]: at, path: path.slice(0, 200) } as { path: string } & Record<K, number>;
  });
}

/** `value`: { page, ends: [{ at, path }], since?: [{ from, path }] }, or null: nothing is counted any more. */
export function setCountdown(pluginId: string, value: unknown): void {
  if (value === null || value === undefined) { clearCountdown(pluginId); return; }
  const v = value as { page?: unknown; ends?: unknown; since?: unknown };
  if (typeof v.page !== 'string' || !Array.isArray(v.ends) || (v.since !== undefined && !Array.isArray(v.since))) throw new Error('setCountdown: expected { page, ends: [{ at, path }], since: [{ from, path }] } or null');
  const ends = moments(v.ends, 'at').sort((a, b) => a.at - b.at);
  const since = moments((v.since as unknown[] | undefined) ?? [], 'from');
  set(ends.length || since.length ? { pluginId, page: v.page.slice(0, 64), ends, since } : null);
}

export function clearCountdown(pluginId?: string): void {
  if (!state || (pluginId && state.pluginId !== pluginId)) return;
  set(null);
}

/** The next end still to come at `now`, or null. */
export const nextEnd = (current: Countdown | null, now: number) => current?.ends.find((e) => e.at > now) ?? null;

/** What the bar writes at `now`: the next end still to come, else the first stopwatch. */
export function shownAt(current: Countdown | null, now: number): { text: string; path: string } | null {
  const next = nextEnd(current, now);
  if (next) return { text: clockText(Math.ceil((next.at - now) / 1000)), path: next.path };
  const up = current?.since[0];
  return up ? { text: clockText(Math.floor((now - up.from) / 1000)), path: up.path } : null;
}

/** 03:42, or 1:05:00 from an hour on. */
export function clockText(seconds: number): string {
  const s = Math.max(0, seconds);
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
