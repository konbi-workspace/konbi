// Justified rows (like Immich and Google Photos): pictures keep their ratio, each row
// fills the width, row height near `target`. The last row isn't stretched.

export function justify(ratios, width, { target = 180, gap = 4, maxStretch = 1.6 } = {}) {
  const rows = [];
  let row = [], sum = 0;
  const flush = (last) => {
    if (!row.length) return;
    const avail = width - gap * (row.length - 1);
    let h = avail / sum;
    if (last && h > target * 1.2) h = target;
    h = Math.min(h, target * maxStretch);
    rows.push({ height: Math.round(h), items: row.map((i) => ({ index: i, width: Math.max(1, Math.floor(ratios[i] * h)) })) });
    row = []; sum = 0;
  };
  ratios.forEach((r, i) => {
    const ratio = r > 0 && Number.isFinite(r) ? Math.min(Math.max(r, 0.25), 4) : 1;
    ratios[i] = ratio;
    row.push(i); sum += ratio;
    if ((width - gap * (row.length - 1)) / sum <= target) flush(false);
  });
  flush(true);
  return rows;
}

/** Total height of laid-out rows. */
export const rowsHeight = (rows, gap = 4) => rows.reduce((a, r) => a + r.height, 0) + gap * Math.max(0, rows.length - 1);

/** "2026-11-01T00:00:00.000Z" -> "November 2026" in the user's language. */
export function monthLabel(timeBucket, locale) {
  const d = new Date(timeBucket);
  if (Number.isNaN(d.getTime())) return String(timeBucket);
  return d.toLocaleDateString(locale || undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
