export function size(bytes, locale) {
  const gb = bytes >= 1e9;
  const value = bytes / (gb ? 1e9 : 1e6);
  return new Intl.NumberFormat(locale, { style: 'unit', unit: gb ? 'gigabyte' : 'megabyte', unitDisplay: 'short', maximumFractionDigits: value < 10 ? 1 : 0 }).format(value);
}

export const count = (n, locale) => new Intl.NumberFormat(locale).format(n);

/** Days Google's daily limit makes it take; 1 when it fits in a day. */
export const days = (bytes) => Math.max(1, Math.ceil(bytes / 2.3e9));

export const percent = (done, total) => (total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0);

export const when = (seconds, locale) => new Intl.DateTimeFormat(locale, { weekday: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(seconds * 1000));
