// Small formatting helpers.

export function formatBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let x = v / 1024, i = 0;
  while (x >= 1024 && i < units.length - 1) { x /= 1024; i++; }
  return `${x < 10 ? x.toFixed(1) : Math.round(x)} ${units[i]}`;
}

/** Expiry choices for a shared link: '1d' | '7d' | '30d' | 'never' -> ISO date or null. */
export function expiryDate(choice, now = Date.now()) {
  const days = { '1d': 1, '7d': 7, '30d': 30 }[choice];
  return days ? new Date(now + days * 86400000).toISOString() : null;
}

/** Public address of a shared link on Immich's site. */
export function linkUrl(origin, link) {
  return `${String(origin).replace(/\/+$/, '')}/share/${link.slug || link.key}`;
}

/** A safe zip / file name from a title. */
export function fileName(title, ext) {
  const base = String(title || 'photos').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'photos';
  return `${base}.${ext}`;
}

/** A video's length as "0:06" or "1:02:03". Immich 3.4 gives milliseconds; earlier answers
 * were "h:mm:ss.fff" texts. Empty when unknown. */
export function videoLength(duration) {
  const text = String(duration ?? '').trim();
  const clock = /^(\d+):(\d{1,2}):(\d{1,2})(\.\d+)?$/.exec(text);
  const seconds = clock ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3])
    : /^\d+(\.\d+)?$/.test(text) ? Math.round(Number(text) / 1000) : 0;
  if (!(Number(text) > 0 || seconds > 0)) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const two = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(seconds % 60)}` : `${m}:${two(seconds % 60)}`;
}
