// Times as the app writes them.
const two = (n) => String(n).padStart(2, '0');

/** Time left or gone by: 03:42, or 1:05:00 from an hour on. `up` rounds a countdown up. */
export function clock(ms, up = true) {
  const s = (up ? Math.ceil : Math.floor)(Math.max(0, ms) / 1000);
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/** The time of day: 10:14. */
export const hour = (ms, locale) => new Date(ms).toLocaleTimeString(locale || undefined, { hour: '2-digit', minute: '2-digit' });

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
/** A calendar event, as api.calendar.createEvent takes it. */
export const event = (title, start, end) => ({ title: title.slice(0, 200), start: iso(start), end: iso(Math.max(end, start + 60_000)) });
