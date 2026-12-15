export function bytes(n, locale) {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'];
  let i = 0;
  let value = Number(n) || 0;
  while (value >= 1000 && i < units.length - 1) { value /= 1000; i += 1; }
  return new Intl.NumberFormat(locale, { style: 'unit', unit: units[i], unitDisplay: 'short', maximumFractionDigits: value < 10 && i ? 1 : 0 }).format(value);
}

export const dateTime = (value, locale) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

const two = (n) => String(n).padStart(2, '0');

/** The schedule is kept in UTC; it is shown and typed in the browser's own time. */
export function localTime(hour, minute, now = new Date()) {
  const d = new Date(now);
  d.setUTCHours(hour, minute, 0, 0);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function utcTime(value, now = new Date()) {
  const [h, m] = String(value).split(':').map(Number);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  const d = new Date(now);
  d.setHours(h, m, 0, 0);
  return { hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}
