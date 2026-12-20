import { describe, expect, it } from 'vitest';
import { easter, season, seasonOf } from '../src/ui/seasons.js';

const name = (y, m, d) => seasonOf(new Date(y, m - 1, d))?.[0] ?? null;

describe('seasons', () => {
  it('finds Easter', () => {
    expect([2026, 2027, 2028].map((y) => easter(y).toDateString())).toEqual(['Sun Apr 05 2026', 'Sun Mar 28 2027', 'Sun Apr 16 2028']);
  });
  it('gives each day its motif, a feast before its season', () => {
    expect([name(2026, 12, 1), name(2026, 12, 24), name(2026, 12, 31), name(2027, 1, 6), name(2027, 1, 7)]).toEqual(['neige', 'noel', 'nouvel-an', 'neige', null]);
    expect([name(2027, 3, 25), name(2027, 3, 26), name(2027, 3, 29), name(2027, 3, 30), name(2027, 5, 4)]).toEqual(['sakura', 'paques', 'paques', 'sakura', 'may-the-4th']);
    expect([name(2027, 2, 14), name(2027, 4, 1), name(2027, 7, 14), name(2027, 10, 31), name(2027, 10, 1), name(2027, 8, 10)]).toEqual(['saint-valentin', 'poisson-d-avril', '14-juillet', 'halloween', 'automne', null]);
  });
  it('is a tile behind the wall, or nothing', () => {
    expect(season(new Date(2027, 4, 4)).backgroundImage).toContain('data:image/svg+xml');
    expect(season(new Date(2027, 7, 10))).toBeNull();
  });

  it('draws every motif in grey (and white)', () => {
    for (let day = 0; day < 366; day += 1) {
      const wall = season(new Date(2028, 0, 1 + day));
      if (!wall) continue;
      const colours = decodeURIComponent(wall.backgroundImage).match(/#[0-9a-f]{6}/g);
      expect(colours.filter((c) => c !== '#8b95a7' && c !== '#ffffff')).toEqual([]);
    }
  });
});
