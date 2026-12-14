import { describe, it, expect } from 'vitest';
import { MENU_OPEN_KEY, MENU_TREE_KEY, keep, loadMenu, readSections, readTree, treeToKeep } from '../src/lib/menu-memory.js';

const store = (init = {}) => {
  const kept = { ...init }; const calls = [];
  return { kept, calls, storage: { get: async (k) => kept[k] ?? null, set: async (k, v, o) => { kept[k] = v; calls.push(o); } } };
};

describe('menu memory', () => {
  it('unfolds every section by default and keeps only known booleans', () => {
    expect(readSections(null)).toEqual({ files: true, shared: true, network: true, links: true, tags: true });
    expect(readSections({ links: false, tags: 'no', other: false })).toEqual({ files: true, shared: true, network: true, links: false, tags: true });
  });
  it('keeps absolute folder paths only, at most 50', () => {
    expect(readTree(['/a', 'b', 3, '/', '/a/b'])).toEqual(['/a', '/a/b']);
    expect(readTree('x')).toEqual([]);
    expect(treeToKeep(new Set(Array.from({ length: 60 }, (_, i) => `/f${i}`)))).toHaveLength(50);
  });
  it('reads back what was kept, synced across devices', async () => {
    const api = store();
    keep(api, MENU_OPEN_KEY, { ...readSections(null), shared: false });
    keep(api, MENU_TREE_KEY, ['/Projets']);
    await new Promise((r) => setTimeout(r, 0));
    expect(api.calls.every((o) => o.sync === true)).toBe(true);
    const m = await loadMenu(api);
    expect(m.sections.shared).toBe(false);
    expect(m.tree).toEqual(['/Projets']);
  });
  it('falls back to defaults when storage fails', async () => {
    const m = await loadMenu({ storage: { get: async () => { throw new Error('x'); } } });
    expect(m).toEqual({ sections: readSections(null), tree: [] });
  });
});
