import { describe, expect, it } from 'vitest';
import { checkPages } from '../pages';

describe('calendar pages without a menu entry', () => {
  it('noMenu is kept only on a calendar page', () => {
    expect(checkPages([{ id: 'g', title: 'G', calendar: true, noMenu: true }])[0].noMenu).toBe(true);
    expect(checkPages([{ id: 'g', title: 'G', noMenu: true }])[0].noMenu).toBeUndefined();
    expect(checkPages([{ id: 'g', title: 'G', calendar: true, noMenu: false }])[0].noMenu).toBeUndefined();
    expect(() => checkPages([{ id: 'g', title: 'G', calendar: true, noMenu: 'yes' }])).toThrow(/noMenu/);
  });
});

describe('calendar pages without a tile', () => {
  it('noTile is kept only on a calendar page', () => {
    expect(checkPages([{ id: 'g', title: 'G', calendar: true, noTile: true }])[0].noTile).toBe(true);
    expect(checkPages([{ id: 'g', title: 'G', noTile: true }])[0].noTile).toBeUndefined();
    expect(checkPages([{ id: 'g', title: 'G', calendar: true }])[0].noTile).toBeUndefined();
    expect(() => checkPages([{ id: 'g', title: 'G', calendar: true, noTile: 'yes' }])).toThrow(/noTile/);
  });
});
