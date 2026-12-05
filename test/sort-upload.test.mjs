// The list's order (SPEC F26) and what a chosen or dropped folder holds (F27).
import { describe, expect, it } from 'vitest';
import { nextSort, sortList, validSort } from '../src/lib/sort.js';
import { cleanRelative, droppedEntries, groupFolders, readEntries } from '../src/lib/upload-tree.js';
import { ranked } from '../src/ui/search-results.js';

const e = (name, size, modified, isDir = false) => ({ name, size, modified, isDir });
const list = [e('b10', 5, 1), e('b2', 50, 3), e('z', 0, 2, true), e('a', 1, 9, true)];
const names = (s) => sortList(list, s, 'en').map((x) => x.name);

describe('sorting', () => {
  it('keeps folders first', () => {
    expect(names({ key: 'name', desc: false })).toEqual(['a', 'z', 'b2', 'b10']);
    expect(names({ key: 'name', desc: true })).toEqual(['z', 'a', 'b10', 'b2']);
    expect(names({ key: 'size', desc: true })).toEqual(['a', 'z', 'b2', 'b10']);
    expect(names({ key: 'modified', desc: true })).toEqual(['a', 'z', 'b2', 'b10']);
  });
  it('flips on a second choice, and distrusts what was stored', () => {
    expect(nextSort({ key: 'name', desc: false }, 'name')).toEqual({ key: 'name', desc: true });
    expect(nextSort({ key: 'name', desc: false }, 'size')).toEqual({ key: 'size', desc: true });
    expect(validSort({ key: 'colour' })).toEqual({ key: 'name', desc: false });
  });
});

describe('folder uploads', () => {
  it('makes paths safe, keeping leading dots', () => {
    expect(cleanRelative('site/.github/ci.yml')).toBe('site/.github/ci.yml');
    expect(cleanRelative('a/../b')).toBe(null);
    expect(cleanRelative('/a//b\\c')).toBe('a/b-c');
  });
  it('groups by folder and skips system files', () => {
    const f = (path) => ({ file: { name: path.split('/').pop() }, path });
    const { folders, loose } = groupFolders([f('s/x'), f('s/d/y'), f('s/.DS_Store'), f('alone')], ['s/empty', 'hollow']);
    expect(folders.map((x) => [x.name, x.files.map((y) => y.path), x.empty])).toEqual([['s', ['x', 'd/y'], ['empty']], ['hollow', [], []]]);
    expect(loose.map((x) => x.name)).toEqual(['alone']);
  });
  it('reads a dropped folder, batch after batch', async () => {
    const leaf = (name) => ({ name, isFile: true, isDirectory: false, file: (ok) => ok({ name }) });
    const folder = (name, ...batches) => ({ name, isFile: false, isDirectory: true, createReader: () => { const left = [...batches, []]; return { readEntries: (ok) => ok(left.shift()) }; } });
    const tree = folder('top', [leaf('1')], [folder('sub', [leaf('2')]), folder('none')]);
    const data = { items: [{ webkitGetAsEntry: () => tree }] };
    const { items, empty } = await readEntries(droppedEntries(data));
    expect(items.map((i) => i.path)).toEqual(['top/1', 'top/sub/2']);
    expect(empty).toEqual(['top/none']);
    expect(droppedEntries({ items: [{ webkitGetAsEntry: () => leaf('x') }] })).toBe(null);
  });
});

describe('search results', () => {
  it('puts the folder on screen first, then names that start with the words; once each', () => {
    const r = (path) => ({ path, name: path.split('/').pop() });
    expect(ranked([[r('/here/old plan')], [r('/old plan'), r('/plan b'), r('/here/old plan'), { name: 'x' }]], 'plan', '/here').map((x) => x.path))
      .toEqual(['/here/old plan', '/plan b', '/old plan']);
  });
});
