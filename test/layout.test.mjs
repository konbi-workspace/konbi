import { describe, it, expect } from 'vitest';
import { justify, rowsHeight, monthLabel } from '../src/lib/layout.js';
import { bucketAssets } from '../src/lib/immich.js';

describe('justified rows', () => {
  it('fills the width', () => {
    const rows = justify([1.5, 1.5, 1, 0.75, 1.33, 2, 1], 1000, { target: 180, gap: 4 });
    for (const r of rows.slice(0, -1)) {
      const w = r.items.reduce((a, i) => a + i.width, 0) + 4 * (r.items.length - 1);
      expect(w).toBeGreaterThan(985); expect(w).toBeLessThanOrEqual(1000);
      expect(r.height).toBeLessThanOrEqual(180);
    }
    expect(rows.flatMap((r) => r.items.map((i) => i.index))).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
  it('keeps the last row at the target height', () => {
    const rows = justify([1], 1000, { target: 180 });
    expect(rows[0].height).toBe(180);
    expect(rowsHeight(rows)).toBe(180);
  });
  it('copes with odd ratios', () => {
    const rows = justify([0, NaN, 50], 600);
    expect(rows.flatMap((r) => r.items).length).toBe(3);
  });
  it('labels months and reads buckets', () => {
    expect(monthLabel('2026-11-01T00:00:00.000Z', 'en')).toBe('November 2026');
    const a = bucketAssets({ id: ['a', 'b'], ratio: [1.5, 0.5], isImage: [true, false], isFavorite: [false, true], fileCreatedAt: ['x', 'y'] });
    expect(a[1]).toMatchObject({ id: 'b', ratio: 0.5, isImage: false, isFavorite: true });
  });
});
