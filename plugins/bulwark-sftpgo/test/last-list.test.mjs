import { describe, expect, it } from 'vitest';
import { recallList, rememberList } from '../src/lib/last-list.js';

const store = () => { const m = new Map(); return { storage: { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); } } }; };
const file = (name) => ({ name, path: `/d/${name}`, isDir: false, isLink: false, size: 1, modified: 2 });

describe('the last listing kept for a full reload', () => {
  it('gives back the entries of the same folder only', async () => {
    const api = store();
    rememberList(api, '/d', [file('a'), file('b')]);
    expect((await recallList(api, '/d')).map((e) => e.name)).toEqual(['a', 'b']);
    expect(await recallList(api, '/other')).toBeNull();
  });
  it('ignores a huge folder and garbage', async () => {
    const api = store();
    rememberList(api, '/d', Array.from({ length: 401 }, (_, i) => file(String(i))));
    expect(await recallList(api, '/d')).toBeNull();
    await api.storage.set('lastList', { path: '/d', entries: [{ nope: 1 }] });
    expect(await recallList(api, '/d')).toBeNull();
  });
  it('never throws without storage', async () => {
    expect(await recallList({}, '/d')).toBeNull();
    expect(() => rememberList({}, '/d', [file('a')])).not.toThrow();
  });
});

import { recallBranches, keepBranches } from '../src/lib/last-list.js';

describe('the menu branches kept for a full reload', () => {
  const folders = [{ path: '/a', name: 'a' }];
  it('gives back what was kept', async () => {
    const api = store();
    keepBranches(api, [['/', folders], ['/a', []]]);
    expect(await recallBranches(api)).toEqual([['/', folders], ['/a', []]]);
  });
  it('keeps no more than the cap and ignores garbage', async () => {
    const api = store();
    keepBranches(api, [['/', Array.from({ length: 801 }, (_, i) => ({ path: `/${i}`, name: String(i) }))]]);
    expect(await recallBranches(api)).toEqual([]);
    await api.storage.set('lastTree', [['/', [{ nope: 1 }]], 'x']);
    expect(await recallBranches(api)).toEqual([]);
    expect(await recallBranches({})).toEqual([]);
  });
});
