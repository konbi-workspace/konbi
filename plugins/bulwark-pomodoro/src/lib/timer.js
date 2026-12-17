import { event } from './clock.js';

// Focus, the Pomodoro method: 25 minutes of focus, 5 of break, a long break of 15 after every fourth
// focus. The state is one small object every frame of the plugin reads; the time left is worked
// out from the moment the phase ends, so nothing has to count.
export const MINUTES = { focus: 25, short: 5, long: 15 };
export const ROUNDS = 4;
export const KEY = 'timer';

const length = (phase) => MINUTES[phase] * 60_000;
const dayOf = (now) => new Date(now).toLocaleDateString('sv-SE');           // the person's own day

export const initial = (now) => ({ phase: 'focus', running: false, endsAt: null, left: length('focus'), done: 0, day: dayOf(now), label: '', task: null, last: null });

/** What was kept, made sound: a new day starts the count again. */
export function read(kept, now) {
  const state = kept && MINUTES[kept.phase] ? kept : initial(now);
  return state.day === dayOf(now) ? state : { ...state, day: dayOf(now), done: 0, last: null };
}

export const remaining = (state, now) => Math.max(0, state.running ? state.endsAt - now : state.left);
export const start = (state, now) => (state.running ? state : { ...state, running: true, endsAt: now + state.left });
export const pause = (state, now) => (state.running ? { ...state, running: false, left: remaining(state, now), endsAt: null } : state);
export const reset = (state) => ({ ...state, running: false, endsAt: null, left: length(state.phase) });

const after = (state, counted) => {
  const done = state.done + (counted ? 1 : 0);
  const phase = state.phase !== 'focus' ? 'focus' : done > 0 && done % ROUNDS === 0 ? 'long' : 'short';
  return { ...state, phase, done, running: false, endsAt: null, left: length(phase) };
};
/** On to the next phase without finishing this one: it does not count. */
export const skip = (state) => after(state, false);

/** At `now`: the state, and the phase that just ran out (or null). The next one waits for Start. */
export function tick(state, now) {
  if (!state.running || now < state.endsAt) return { state, ended: null };
  const next = after(state, state.phase === 'focus');
  if (state.phase === 'focus') next.last = { label: state.label, start: state.endsAt - length('focus'), end: state.endsAt };
  return { state: next, ended: state.phase };
}

export { clock } from './clock.js';

/** The task worked on ({ id, title, due }), or none: its title is what the calendar will say. */
export const withTask = (state, task) => ({
  ...state,
  task: task ? { id: String(task.id), title: String(task.title || '').slice(0, 200), due: task.dueDate ?? task.due ?? null } : null,
  label: task ? String(task.title || '').slice(0, 200) : '',
});

/** A finished focus as a calendar event. */
export const asEvent = (last, fallback) => event(last.label || fallback, last.start, last.end);
