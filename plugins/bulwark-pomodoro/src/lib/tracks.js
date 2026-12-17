// The time spent on tasks (the Timer tab), as on a forge ticket: one stopwatch per task, stopped
// and started again as often as one likes, its time adding up. A running one only remembers
// since when, so nothing has to count.
export const KEY = 'tracks';
export const MAX_TRACKS = 30;
const MAX_SESSIONS = 100;                                   // the total is kept apart: none is lost

export const read = (kept) => (Array.isArray(kept) ? kept.filter((t) => t && t.id && Array.isArray(t.sessions)) : []);

export const spent = (t, now) => t.total + (t.since ? now - t.since : 0);
const run = (t, now) => (t.since ? t : { ...t, since: now });
const halt = (t, now) => (t.since ? { ...t, since: null, total: spent(t, now), sessions: [...t.sessions, { from: t.since, to: now }].slice(-MAX_SESSIONS) } : t);
const change = (list, id, how) => list.map((t) => (t.id === id ? how(t) : t));

export const start = (list, id, now) => change(list, id, (t) => run(t, now));
export const stop = (list, id, now) => change(list, id, (t) => halt(t, now));
export const remove = (list, id) => list.filter((t) => t.id !== id);

/** Starts on a task, or on a few words. What was already timed goes on where it was, on top.
 *  Unchanged when there are too many. */
export function open(list, { task = null, name = '' }, now) {
  const taskId = task ? String(task.id) : null;
  const title = String(task ? task.title || '' : name).trim().slice(0, 200);
  const same = list.find((t) => (taskId ? t.taskId === taskId : !t.taskId && title !== '' && t.title === title));
  if (same) return [run(same, now), ...list.filter((t) => t !== same)];
  if (list.length >= MAX_TRACKS) return list;
  const id = `${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return [{ id, taskId, title, total: 0, since: now, sessions: [] }, ...list];
}
