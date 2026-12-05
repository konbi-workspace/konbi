// Sizes and dates in the user's language. From Bulwark's Nextcloud plugin (AGPL-3.0).

export { formatSize } from '../../shared/photo-editor/src/size.js';

export function formatDate(ms, locale) {
  if (!ms) return '';
  try {
    return new Intl.DateTimeFormat(locale || undefined, { dateStyle: 'medium' }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}
