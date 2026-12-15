import { describe, expect, it } from 'vitest';
import { baseName, cleanName, hostOf, joinPath, normalizePath, originOf, parentPath, uniqueName } from '../src/lib/paths.js';

describe('paths', () => {
  it('normalises', () => {
    expect(normalizePath('')).toBe('/');
    expect(normalizePath('a//b/./c/')).toBe('/a/b/c');
    expect(normalizePath('/Mail attachments/2026')).toBe('/Mail attachments/2026');
  });
  it('rejects .. and control characters instead of resolving them', () => {
    expect(() => normalizePath('/a/../b')).toThrow(/bad_path/);
    expect(() => normalizePath('..')).toThrow(/bad_path/);
    expect(() => normalizePath('/a\u0000b')).toThrow(/bad_path/);
  });
  it('joins, parents and base names', () => {
    expect(joinPath('/a', 'b.txt')).toBe('/a/b.txt');
    expect(joinPath('/', '../etc/passwd')).toBe('/-etc-passwd');
    expect(parentPath('/a/b')).toBe('/a');
    expect(parentPath('/a')).toBe('/');
    expect(parentPath('/')).toBe('/');
    expect(baseName('/a/b.txt')).toBe('b.txt');
  });
  it('cleans names', () => {
    expect(cleanName('..hidden')).toBe('hidden');
    expect(cleanName('a/b\\c')).toBe('a-b-c');
    expect(cleanName('  \u0007  ')).toBe('file');
    expect(cleanName('Résumé.pdf')).toBe('Résumé.pdf');
  });
  it('makes unique names', () => {
    expect(uniqueName('a.txt', ['b.txt'])).toBe('a.txt');
    expect(uniqueName('a.txt', ['A.TXT', 'a (2).txt'])).toBe('a (3).txt');
    expect(uniqueName('Makefile', ['makefile'])).toBe('Makefile (2)');
  });
  it('reads origins', () => {
    expect(originOf('files.example.com')).toBe('https://files.example.com');
    expect(originOf('https://files.example.com/web/client')).toBe('https://files.example.com');
    expect(originOf('ftp://x')).toBe(null);
    expect(originOf('')).toBe(null);
    expect(hostOf('https://files.example.com')).toBe('files.example.com');
  });
});

import { sharedBreadcrumb as _sharedBreadcrumb, compactBreadcrumb as _compactBreadcrumb } from '../src/lib/paths.js';
import { test as _test, expect as _expect } from 'vitest';
_test('inside a shared folder the trail starts at Shared with me', () => {
  _expect(_sharedBreadcrumb('/konbi/a/b', '/konbi').map((c) => [c.name, c.path, !!c.shared]))
    .toEqual([['', '/konbi', true], ['konbi', '/konbi', false], ['a', '/konbi/a', false], ['b', '/konbi/a/b', false]]);
  _expect(_compactBreadcrumb('/konbi', { sharedRoot: '/konbi' }).length).toBe(2);
});
