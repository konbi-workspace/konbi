// The figures of the bar under Drive's list (SPEC F32), without the drawing.

/** How full: percent (0–100), what is left, and a level: ok, almost (from 90 %), full.
 * null without a limit. */
export function fill(usage) {
  const quota = Number(usage?.quota) || 0;
  if (quota <= 0) return null;
  const used = Math.max(0, Number(usage.used) || 0);
  const ratio = used / quota;
  return { percent: Math.min(100, ratio * 100), free: Math.max(0, quota - used), level: ratio >= 1 ? 'full' : ratio >= 0.9 ? 'almost' : 'ok' };
}

/** How many items, and what the files among them weigh (folders' contents aren't known). */
export function weigh(entries) {
  return { count: entries.length, size: entries.reduce((sum, e) => sum + (e.isDir ? 0 : Number(e.size) || 0), 0) };
}
