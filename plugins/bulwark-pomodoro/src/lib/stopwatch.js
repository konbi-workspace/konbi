// The stopwatch: start, laps, pause, stop. Null when there is none. Once stopped it can go in
// the calendar, from the first start to the moment the work ended.
import { event } from './clock.js';

export const KEY = 'stopwatch';
export const MAX_LAPS = 100;

export const fresh = (name = '') => ({ name, startedAt: null, running: false, since: null, before: 0, laps: [], pausedAt: null, stoppedAt: null, added: false });
export const read = (kept) => (kept && typeof kept === 'object' ? { ...fresh(), ...kept } : fresh());

export const elapsed = (s, now) => s.before + (s.running ? now - s.since : 0);
/** Starts, or goes on after a pause or a stop. */
export const start = (s, now) => (s.running ? s : { ...s, startedAt: s.startedAt ?? now, running: true, since: now, pausedAt: null, stoppedAt: null, added: false });
export const pause = (s, now) => (s.running ? { ...s, running: false, before: elapsed(s, now), since: null, pausedAt: now } : s);
export const stop = (s, now) => (s.startedAt === null || s.stoppedAt ? s : { ...pause(s, now), stoppedAt: s.running ? now : s.pausedAt });
export const lap = (s, now) => (s.running && s.laps.length < MAX_LAPS ? { ...s, laps: [...s.laps, elapsed(s, now)] } : s);
export const clear = () => fresh();

/** The laps, latest first: number, its own duration, the total at its end. */
export const laps = (s) => s.laps.map((total, i) => ({ n: i + 1, took: total - (s.laps[i - 1] ?? 0), total })).reverse();

export const asEvent = (s, fallback) => event(s.name.trim() || fallback, s.startedAt, s.stoppedAt);
