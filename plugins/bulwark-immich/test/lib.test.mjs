import { describe, it, expect, vi } from 'vitest';
import { parseRoute, routePath } from '../src/lib/routes.js';
import { selectRange, toggle } from '../src/lib/selection.js';
import { expiryDate, fileName, formatBytes, linkUrl } from '../src/lib/format.js';
import { isMedia, multipart, uploadFiles } from '../src/lib/upload.js';
import { query, supportedVersion, timelineParams, toItem } from '../src/lib/immich.js';
import { withPlurals } from '../src/lib/host.js';

describe('routes', () => {
  it('reads and writes each view', () => {
    expect(parseRoute('')).toEqual({ kind: 'photos' });
    expect(parseRoute('trash')).toEqual({ kind: 'trash' });
    expect(parseRoute('albums/abc')).toEqual({ kind: 'album', id: 'abc' });
    expect(parseRoute('places/S%C3%A3o%20Paulo')).toEqual({ kind: 'place', id: 'São Paulo' });
    expect(parseRoute('nope/x')).toEqual({ kind: 'photos' });
    expect(routePath('place', 'New York')).toBe('places/New%20York');
    expect(routePath('photos')).toBe('');
    for (const [k, id] of [['album', 'a1'], ['place', 'Paris'], ['links']]) expect(parseRoute(routePath(k, id))).toEqual(id ? { kind: k, id } : { kind: k });
  });
});

describe('selection', () => {
  it('toggles and selects ranges in grid order', () => {
    const order = ['a', 'b', 'c', 'd'];
    let s = toggle(new Set(), 'b');
    expect([...s]).toEqual(['b']);
    s = selectRange(s, order, 'b', 'd');
    expect([...s].sort()).toEqual(['b', 'c', 'd']);
    expect([...toggle(s, 'c')].sort()).toEqual(['b', 'd']);
  });
});

describe('format', () => {
  it('formats sizes, expiries, links and names', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(3.5 * 1024 * 1024)).toBe('3.5 MB');
    expect(expiryDate('never')).toBeNull();
    expect(expiryDate('1d', 0)).toBe(new Date(86400000).toISOString());
    expect(linkUrl('https://photos.x/', { key: 'k' })).toBe('https://photos.x/share/k');
    expect(linkUrl('https://photos.x', { key: 'k', slug: 'trip' })).toBe('https://photos.x/share/trip');
    expect(fileName('Trip: 2026/07', 'zip')).toBe('Trip 2026 07.zip');
  });
});

describe('immich helpers', () => {
  it('builds timeline parameters for each view', () => {
    expect(timelineParams()).toEqual({ order: 'desc', visibility: 'timeline' });
    expect(timelineParams({ view: 'trash' })).toEqual({ order: 'desc', isTrashed: true });
    expect(timelineParams({ view: 'archive' })).toEqual({ order: 'desc', visibility: 'archive' });
    expect(timelineParams({ albumId: 'x' })).toEqual({ order: 'desc', albumId: 'x' });
    expect(query({ a: 1, b: '', c: null, d: 'x y' })).toBe('?a=1&d=x%20y');
  });
  it('turns a list of assets into grid items, rotated pictures included', () => {
    expect(toItem({ id: '1', type: 'IMAGE', exifInfo: { exifImageWidth: 400, exifImageHeight: 200, orientation: '6' } }).ratio).toBe(0.5);
    expect(toItem({ id: '2', type: 'VIDEO', duration: '0:00:06.0' })).toMatchObject({ isImage: false, ratio: 1 });
    expect(supportedVersion({ major: 3 })).toBe(true);
    expect(supportedVersion({ major: 4 })).toBe(false);
  });
});

describe('upload', () => {
  const file = (name, size, type = '') => ({ name, size, type, lastModified: 0, arrayBuffer: async () => new TextEncoder().encode(name).buffer });
  it('knows media files', () => {
    expect(isMedia({ name: 'a.HEIC' })).toBe(true);
    expect(isMedia({ name: 'x', type: 'video/mp4' })).toBe(true);
    expect(isMedia({ name: 'notes.txt', type: 'text/plain' })).toBe(false);
  });
  it('builds multipart bodies', () => {
    const { body, contentType } = multipart([{ name: 'a', value: '1' }, { name: 'f', file: { name: 'x.jpg', type: 'image/jpeg', bytes: new Uint8Array([1, 2]) } }], 'B');
    const text = new TextDecoder().decode(body);
    expect(contentType).toBe('multipart/form-data; boundary=B');
    expect(text).toContain('name="a"\r\n\r\n1\r\n');
    expect(text).toContain('filename="x.jpg"');
    expect(text.endsWith('--B--\r\n')).toBe(true);
  });
  it('skips duplicates, big and non-media files, then fills the album', async () => {
    const immich = {
      uploadCheck: vi.fn(async ([a]) => ({ results: [a.checksum === (await sha('dup.jpg')) ? { action: 'reject', assetId: 'old' } : { action: 'accept' }] })),
      upload: vi.fn(async () => ({ id: 'new', status: 'created' })),
      addToAlbum: vi.fn(async () => []),
    };
    const res = await uploadFiles(immich, [file('a.jpg', 10), file('dup.jpg', 10), file('big.mov', 200 * 1024 * 1024), file('x.txt', 1, 'text/plain')], { albumId: 'al' });
    expect(res.uploaded).toEqual(['new']);
    expect(res.duplicates).toBe(1);
    expect(res.skipped.map((s) => s.reason)).toEqual(['size', 'type']);
    expect(immich.addToAlbum).toHaveBeenCalledWith('al', ['new', 'old']);
  });
});

async function sha(text) {
  const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

describe('plurals', () => {
  it('uses the _one text for a count of 1', () => {
    const texts = { 'x': '{count} items', 'x_one': 'one item' };
    const api = withPlurals({ i18n: { t: (k, v) => (texts[k] ? texts[k].replace('{count}', v?.count) : k) } });
    expect(api.i18n.t('x', { count: 1 })).toBe('one item');
    expect(api.i18n.t('x', { count: 3 })).toBe('3 items');
    expect(api.i18n.t('y', { count: 1 })).toBe('y');
  });
});

import { onThisDay } from '../src/ui/memories.js';
describe('memories', () => {
  it('keeps past years with pictures, newest first', () => {
    const today = new Date('2026-11-27T10:00:00Z');
    const m = (id, year, n = 1, extra = {}) => ({ id, data: { year }, assets: Array.from({ length: n }, (_, i) => ({ id: `${id}${i}`, type: 'IMAGE' })), ...extra });
    const r = onThisDay([m('a', 2023), m('b', 2025, 2), m('c', 2026), m('d', 2024, 0), m('e', 2022, 1, { isTrashed: true })], today);
    expect(r.map((x) => [x.year, x.ago, x.items.length])).toEqual([[2025, 1, 2], [2023, 3, 1]]);
  });
});

describe('apps route', () => {
  it('has its own address', () => { expect(parseRoute('apps')).toEqual({ kind: 'apps' }); expect(routePath('apps')).toBe('apps'); });
});

describe('people and search routes', () => {
  it('opens a person and a search', () => {
    expect(parseRoute('people')).toEqual({ kind: 'people' });
    expect(parseRoute('people/abc')).toEqual({ kind: 'person', id: 'abc' });
    expect(parseRoute('search/plage%20bleue')).toEqual({ kind: 'search', id: 'plage bleue' });
    expect(parseRoute('search')).toEqual({ kind: 'photos' });
    expect(routePath('person', 'abc')).toBe('people/abc');
    expect(routePath('search', 'plage bleue')).toBe('search/plage%20bleue');
  });
});
