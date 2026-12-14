import { describe, it, expect } from 'vitest';
import { aheadOf, keyIntent, neighbour, onlyPictures, position } from '../src/lib/browse.js';
import { createByteCache } from '../src/lib/cache.js';
import { paneAction } from '../src/lib/preview.js';
import { FITTED, clamp, fitScale, rotate, scaleOf, toggle, zoomBy } from '../src/lib/zoom.js';

const f = (name, size = 10) => ({ name, path: `/d/${name}`, size, isDir: false });
const list = [{ name: 'sub', path: '/d/sub', isDir: true }, f('a.png'), f('b.zip'), f('c.pdf'), f('d.png', 50 * 1024 * 1024)];

describe('going through a folder', () => {
  it('steps over folders and stops at the ends', () => {
    expect(neighbour(list, '/d/a.png', 1).name).toBe('b.zip');
    expect(neighbour(list, '/d/a.png', -1)).toBe(null);
    expect(neighbour(list, '/d/d.png', 1)).toBe(null);
    expect(neighbour(list, '/d/gone', 1)).toBe(null);
    expect(position(list, '/d/c.pdf')).toEqual({ at: 3, of: 4 });
  });
  it('fetches only small pictures and PDFs ahead', () => {
    expect(aheadOf(list, '/d/b.zip').map((e) => e.name)).toEqual(['c.pdf', 'a.png']);
    expect(aheadOf(list, '/d/c.pdf')).toEqual([]);
  });
  it('leaves keys alone where they already mean something', () => {
    const key = (k, more = {}) => keyIntent({ key: k, target: { closest: () => null }, ...more });
    expect(key('ArrowDown')).toBe('down');
    expect(key('j')).toBe('down');
    expect(key('k')).toBe('up');
    expect(key('J', { shiftKey: true })).toBe(null);
    expect(key('Escape')).toBe('close');
    expect(key('a')).toBe(null);
    expect(key('ArrowLeft', { altKey: true })).toBe(null);
    expect(key('ArrowDown', { target: { closest: () => ({}) } })).toBe(null);
  });
  it('shows every file, with its editor where it has no preview', () => {
    expect(paneAction(f('b.zip'))).toBe('view');
    expect(paneAction(f('a.docx'))).toBe('edit');
    expect(paneAction({ name: 'sub', isDir: true })).toBe(null);
  });
});

describe('byte cache', () => {
  it('loads once, drops the oldest, forgets failures', async () => {
    const cache = createByteCache({ total: 10, each: 8 });
    let loads = 0;
    const get = (k, n) => cache.get(k, async () => { loads++; return new Uint8Array(n); });
    await Promise.all([get('a', 6), get('a', 6)]);
    expect(loads).toBe(1);
    await get('b', 6); await get('b', 6);
    expect(loads).toBe(2);
    await get('a', 6);                                  // pushed out by b
    expect(loads).toBe(3);
    await expect(cache.get('x', async () => { throw new Error('no'); })).rejects.toThrow('no');
    await get('x', 1);
    expect(loads).toBe(4);
  });
});

describe('picture geometry', () => {
  const picture = { w: 2000, h: 1000 }, box = { w: 500, h: 500 };
  it('fits, also when turned, and never blows a small picture up', () => {
    expect(fitScale(picture, box)).toBe(0.25);
    expect(fitScale(picture, box, 90)).toBe(0.25);
    expect(fitScale({ w: 10, h: 10 }, box)).toBe(1);
    expect(rotate(rotate({ ...FITTED, scale: 3 }))).toEqual({ ...FITTED, turn: 180 });
  });
  it('zooms around the pointer and keeps the picture in the box', () => {
    const v = zoomBy(FITTED, 4, picture, box, { x: 100, y: 0 });
    expect(v.scale).toBe(1);
    expect(v.x).toBe(-300);
    expect(clamp({ ...v, x: 9999, y: -9999 }, picture, box)).toMatchObject({ x: 750, y: -250 });
    expect(zoomBy(v, 1000, picture, box).scale).toBe(8);
  });
  it('a click goes to actual size and back', () => {
    const big = toggle(FITTED, picture, box);
    expect(scaleOf(big, picture, box)).toBe(1);
    expect(toggle(big, picture, box)).toEqual(FITTED);
    expect(toggle(FITTED, { w: 100, h: 100 }, box).scale).toBe(2);
  });

  it('goes through pictures only, with two ahead and one behind (F37)', () => {
    const e = (name, size = 1000) => ({ name, path: `/d/${name}`, isDir: false, size });
    const list = [e('a.png'), e('notes.pdf'), e('b.jpg'), e('song.mp3'), e('c.webp'), e('d.gif'), e('e.zip')];
    expect(neighbour(list, '/d/a.png', 1, onlyPictures).name).toBe('b.jpg');
    expect(neighbour(list, '/d/b.jpg', 1, onlyPictures).name).toBe('c.webp');
    expect(neighbour(list, '/d/a.png', -1, onlyPictures)).toBe(null);
    expect(neighbour(list, '/d/d.gif', 1, onlyPictures)).toBe(null);
    expect(position(list, '/d/c.webp', onlyPictures)).toEqual({ at: 3, of: 4 });
    expect(aheadOf(list, '/d/b.jpg', onlyPictures).map((x) => x.name)).toEqual(['c.webp', 'd.gif', 'a.png']);
    expect(aheadOf(list, '/d/b.jpg').map((x) => x.name)).toEqual(['notes.pdf']);   // without the filter: the next one (a song, not fetched) and the one before
  });
});
