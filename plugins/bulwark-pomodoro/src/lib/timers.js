// The countdowns: several at once, each with a name or none. The time left is worked out from
// the moment each one ends, so nothing has to count.
export const KEY = 'timers';
export const PRESETS = [5, 15, 25];
export const MAX_TIMERS = 20;
export const MAX_MINUTES = 24 * 60;

export const read = (kept) => (Array.isArray(kept) ? kept.filter((t) => t && t.id && t.minutes > 0) : []);

/** Whole minutes from 1 to a day, or null. */
export function minutesOf(text) {
  const n = Number(String(text).trim().replace(',', '.'));
  return Number.isInteger(n) && n >= 1 && n <= MAX_MINUTES ? n : null;
}

/** A new countdown, running, above the others. Unchanged when there are too many. */
export function add(timers, name, minutes, now) {
  if (timers.length >= MAX_TIMERS) return timers;
  const id = `${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return [{ id, name: name.trim().slice(0, 80), minutes, running: true, endsAt: now + minutes * 60_000, left: minutes * 60_000, endedAt: null }, ...timers];
}

export const remaining = (t, now) => Math.max(0, t.running ? t.endsAt - now : t.left);
const change = (timers, id, how) => timers.map((t) => (t.id === id ? how(t) : t));
export const pause = (timers, id, now) => change(timers, id, (t) => (t.running ? { ...t, running: false, left: remaining(t, now), endsAt: null } : t));
export const resume = (timers, id, now) => change(timers, id, (t) => (t.running || t.endedAt ? t : { ...t, running: true, endsAt: now + t.left }));
export const again = (timers, id, now) => change(timers, id, (t) => ({ ...t, running: true, endsAt: now + t.minutes * 60_000, left: t.minutes * 60_000, endedAt: null }));
export const remove = (timers, id) => timers.filter((t) => t.id !== id);

/** At `now`: the countdowns, and those that just ran out (they stay, until closed). */
export function tick(timers, now) {
  const ended = timers.filter((t) => t.running && now >= t.endsAt);
  if (!ended.length) return { timers, ended };
  return { timers: timers.map((t) => (ended.includes(t) ? { ...t, running: false, left: 0, endedAt: t.endsAt, endsAt: null } : t)), ended };
}
