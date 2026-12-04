// Sizes and dates in the user's language. From Bulwark's Nextcloud plugin (AGPL-3.0).

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
const FRENCH_UNITS = ['o', 'Ko', 'Mo', 'Go', 'To'];

export function formatSize(bytes, locale) {
  let n = Number(bytes) || 0;
  let unit = 0;
  while (n >= 1024 && unit < UNITS.length - 1) { n /= 1024; unit++; }
  const digits = unit === 0 || n >= 100 ? 0 : 1;
  let text;
  try {
    text = new Intl.NumberFormat(locale || undefined, { maximumFractionDigits: digits }).format(n);
  } catch {
    text = n.toFixed(digits);
  }
  const units = String(locale || '').startsWith('fr') ? FRENCH_UNITS : UNITS;
  return `${text} ${units[unit]}`;
}

export function formatDate(ms, locale) {
  if (!ms) return '';
  try {
    return new Intl.DateTimeFormat(locale || undefined, { dateStyle: 'medium' }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}
