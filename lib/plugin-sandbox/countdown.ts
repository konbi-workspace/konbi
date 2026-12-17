// konbi: what a plugin counts down (the Time app's timers), shown in the app bar where the
// notification bell is. The plugin says once when each ends (`api.ui.setCountdown`); the
// webmail counts by itself, so a plugin frame slowed down by the browser changes nothing.

export interface Countdown {
  pluginId: string;
  /** The plugin page a click goes to. */
  page: string;
  /** When each one ends, the next first, with where in the page it is. */
  ends: { at: number; path: string }[];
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

/** `value`: { page, ends: [{ at, path }] }, or null: nothing is counted down any more. */
export function setCountdown(pluginId: string, value: unknown): void {
  if (value === null || value === undefined) { clearCountdown(pluginId); return; }
  const v = value as { page?: unknown; ends?: unknown };
  if (typeof v.page !== 'string' || !Array.isArray(v.ends)) throw new Error('setCountdown: expected { page, ends: [{ at, path }] } or null');
  const ends = v.ends.slice(0, MAX_COUNTDOWNS).map((e) => {
    const at = (e as { at?: unknown } | null)?.at;
    const path = (e as { path?: unknown } | null)?.path ?? '';
    if (typeof at !== 'number' || !Number.isFinite(at) || typeof path !== 'string') throw new Error('setCountdown: each end needs a time and a path');
    return { at, path: path.slice(0, 200) };
  }).sort((a, b) => a.at - b.at);
  set(ends.length ? { pluginId, page: v.page.slice(0, 64), ends } : null);
}

export function clearCountdown(pluginId?: string): void {
  if (!state || (pluginId && state.pluginId !== pluginId)) return;
  set(null);
}

/** The next end still to come at `now`, or null. */
export const nextEnd = (current: Countdown | null, now: number) => current?.ends.find((e) => e.at > now) ?? null;

/** 03:42, or 1:05:00 from an hour on. */
export function timeLeft(ms: number): string {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
