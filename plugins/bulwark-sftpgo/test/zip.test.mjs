import { describe, it, expect } from 'vitest';
import { readZip, safeEntryPath, extractFolderName, zipName, isZip } from '../src/lib/zip.js';

// A tiny zip writer (stored entries) for the tests.
function makeZip(entries) {
  const enc = new TextEncoder(); const parts = []; const central = []; let off = 0;
  for (const [name, text, flags = 0x800] of entries) {
    const n = enc.encode(name); const d = enc.encode(text ?? '');
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(6, flags, true); lh.setUint32(18, d.length, true); lh.setUint32(22, d.length, true); lh.setUint16(26, n.length, true);
    parts.push(new Uint8Array(lh.buffer), n, d);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(8, flags, true); ch.setUint32(20, d.length, true); ch.setUint32(24, d.length, true); ch.setUint16(28, n.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), n);
    off += 30 + n.length + d.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
  return out;
}

describe('zip', () => {
  it('names', () => {
    expect(zipName('Photos')).toBe('Photos.zip');
    expect(extractFolderName('Report.ZIP')).toBe('Report');
    expect(isZip({ name: 'a.zip' })).toBe(true);
    expect(isZip({ name: 'a.zip', isDir: true })).toBe(false);
  });
  it('keeps entry paths safe', () => {
    expect(safeEntryPath('a/b.txt')).toBe('a/b.txt');
    expect(safeEntryPath('/etc/passwd')).toBe('etc/passwd');
    expect(safeEntryPath('a\\b.txt')).toBe('a/b.txt');
    expect(safeEntryPath('../evil')).toBe(null);
    expect(safeEntryPath('__MACOSX/x')).toBe(null);
  });
  it('reads files and folders, including nested and empty ones', async () => {
    const z = readZip(makeZip([['docs/', ''], ['docs/a.txt', 'hello'], ['x/y/z.txt', 'deep'], ['empty/', ''], ['../bad', 'no']]));
    expect(z.files.map((f) => f.path)).toEqual(['docs/a.txt', 'x/y/z.txt']);
    expect(z.folders).toEqual(['docs', 'empty', 'x', 'x/y']);
    expect(new TextDecoder().decode(await z.files[0].read())).toBe('hello');
  });
  it('refuses encrypted and broken archives', () => {
    expect(() => readZip(makeZip([['a.txt', 'x', 1]]))).toThrow();
    expect(() => readZip(new Uint8Array([1, 2, 3]))).toThrow();
  });
});

import { stripCommonFolders, joinRelative } from '../src/lib/zip.js';
describe('extract paths', () => {
  it('drops shared leading folders, keeps the rest', () => {
    const z = stripCommonFolders({ files: [{ path: 'home/Box/a.txt' }, { path: 'home/Box/in/b.txt' }], folders: ['home', 'home/Box', 'home/Box/in'] });
    expect(z.files.map((f) => f.path)).toEqual(['a.txt', 'in/b.txt']);
    expect(z.folders).toEqual(['in']);
    expect(stripCommonFolders({ files: [{ path: 'a.txt' }, { path: 'x/b.txt' }], folders: ['x'] }).files[1].path).toBe('x/b.txt');
  });
  it('joins segment by segment', () => {
    expect(joinRelative('/Box (2)', 'in/b.txt')).toBe('/Box (2)/in/b.txt');
    expect(joinRelative('/', 'a.txt')).toBe('/a.txt');
  });
});
