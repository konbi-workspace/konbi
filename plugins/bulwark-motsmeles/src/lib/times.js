// Each day's time, kept with the account: the day's grid finished in so many seconds.
// The best of the day stays (a grid started again and finished faster replaces it); a year is kept.

export const TIMES = 'times';                            // {"2026-12-14": 312, ...}
const KEPT_DAYS = 366;

/** The times with this day's finish added, or the same object when it changes nothing. */
export function record(times, day, seconds) {
  const all = times && typeof times === 'object' ? times : {};
  if (!(seconds > 0) || (all[day] > 0 && all[day] <= seconds)) return all;
  const next = { ...all, [day]: Math.round(seconds) };
  const days = Object.keys(next).sort();
  for (const old of days.slice(0, Math.max(0, days.length - KEPT_DAYS))) delete next[old];
  return next;
}

/** The seven days up to `today` (oldest first, a missing one null) and the best time ever. */
export function summary(times, today) {
  const all = times && typeof times === 'object' ? times : {};
  const [y, m, d] = today.split('-').map(Number);
  const week = [];
  for (let back = 6; back >= 0; back--) {
    const date = new Date(y, m - 1, d - back);
    const two = (n) => String(n).padStart(2, '0');
    const key = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
    week.push([key, all[key] > 0 ? all[key] : null]);
  }
  const values = Object.values(all).filter((s) => s > 0);
  return { week, best: values.length ? Math.min(...values) : null, days: values.length };
}
