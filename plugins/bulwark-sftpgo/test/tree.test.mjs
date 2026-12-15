import { describe, it, expect } from 'vitest';
import { BRANCH_LIMIT, ancestors, currentFolder, treeKey, visibleRows } from '../src/lib/tree.js';

const ok = (...names) => ({ status: 'ok', folders: names.map((p) => ({ path: p, name: p.split('/').pop() })) });

describe('folder tree', () => {
  it('lists ancestors', () => {
    expect(ancestors('/a/b/c')).toEqual(['/', '/a', '/a/b', '/a/b/c']);
    expect(ancestors('/')).toEqual(['/']);
  });
  it('draws open branches depth first, with chevrons only where needed', () => {
    const b = new Map([['/', ok('/A', '/B')], ['/A', ok('/A/x')], ['/A/x', ok()]]);
    const rows = visibleRows(b, new Set(['/A']));
    expect(rows.map((r) => [r.path, r.level, r.open, r.hasChildren])).toEqual([
      ['/A', 1, true, true], ['/A/x', 2, false, false], ['/B', 1, false, true],
    ]);
  });
  it('shows a retry row for a failed branch and cuts long ones', () => {
    const many = ok(...Array.from({ length: BRANCH_LIMIT + 5 }, (_, i) => `/f${i}`));
    const b = new Map([['/', many], ['/f0', { status: 'error', folders: [] }]]);
    const rows = visibleRows(b, new Set(['/f0']));
    expect(rows[1]).toEqual({ error: '/f0', level: 2 });
    expect(rows.at(-1)).toEqual({ more: '/', level: 1 });
    expect(rows.filter((r) => r.path).length).toBe(BRANCH_LIMIT);
  });
  it('highlights the folder, or the parent of a selected file', () => {
    const b = new Map([['/', ok('/A')], ['/A', ok('/A/x')]]);
    expect(currentFolder('/A/x', b)).toBe('/A/x');
    expect(currentFolder('/A/report.pdf', b)).toBe('/A');
    expect(currentFolder('/', b)).toBe('/');
  });
  it('moves with the keyboard like a tree', () => {
    const b = new Map([['/', ok('/A', '/B')], ['/A', ok('/A/x')]]);
    const closed = visibleRows(b, new Set());
    expect(treeKey('ArrowRight', closed, 0)).toEqual({ toggle: '/A' });
    expect(treeKey('Enter', closed, 1)).toEqual({ open: '/B' });
    expect(treeKey('ArrowLeft', closed, 0)).toEqual({ focus: -1 });
    const open = visibleRows(b, new Set(['/A']));
    expect(treeKey('ArrowRight', open, 0)).toEqual({ focus: 1 });
    expect(treeKey('ArrowLeft', open, 1)).toEqual({ focus: 0 });
    expect(treeKey('ArrowLeft', open, 0)).toEqual({ toggle: '/A' });
    expect(treeKey('ArrowDown', open, 2)).toBe(null);
  });
});

import { compactBreadcrumb } from '../src/lib/paths.js';
describe('compact breadcrumb', () => {
  it('keeps short paths as they are', () => {
    expect(compactBreadcrumb('/a/b').map((c) => c.name)).toEqual(['', 'a', 'b']);
  });
  it('collapses the middle of deep paths, "…" leading one level above', () => {
    const c = compactBreadcrumb('/a/b/c/d/e');
    expect(c.map((x) => x.name)).toEqual(['', '…', 'd', 'e']);
    expect(c[1].path).toBe('/a/b/c');
  });
  it('shortens long names', () => {
    const c = compactBreadcrumb('/' + 'x'.repeat(40), { max: 10 });
    expect(c[1].name).toBe('xxxxxxxxx…');
  });
});

import { isFixedFolder, moveTarget } from '../src/lib/dnd.js';
describe('drag to move', () => {
  it('moves into another folder', () => {
    expect(moveTarget('/A/report.pdf', '/B')).toBe('/B/report.pdf');
    expect(moveTarget('/A/x', '/')).toBe('/x');
  });
  it('refuses pointless or impossible moves', () => {
    expect(moveTarget('/A/report.pdf', '/A')).toBe(null);
    expect(moveTarget('/A', '/A')).toBe(null);
    expect(moveTarget('/A', '/A/sub')).toBe(null);
    expect(moveTarget('/AB', '/A')).toBe('/A/AB');
  });
});

import { createClient } from '../src/lib/client.js';
import { fakeApi } from '../test-utils/fake-api.mjs';
describe('listing cache', () => {
  it('shares one request for the same folder and clears on a change', async () => {
    const api = fakeApi({ handlers: { 'proxy.fetch': async () => ({ status: 200, ok: true, headers: {}, body: [] }) } });
    const dirs = () => api.calls('proxy.fetch').filter((c) => c.args[1].includes('/dirs?path=%2FA') && (c.args[2]?.method ?? 'GET') === 'GET').length;
    const c = createClient(api, 'https://files.example.com');
    await Promise.all([c.list('/A'), c.list('/A'), c.list('/A')]);
    expect(dirs()).toBe(1);
    await c.mkdir('/A/new');
    await c.list('/A');
    expect(dirs()).toBe(2);
    await c.list('/A', { fresh: true });
    expect(dirs()).toBe(3);
  });
});

describe('shared folders at the top of Drive', () => {
  it('are recognised when the server refuses to move them', () => {
    expect(isFixedFolder('/konbi', { code: 'forbidden' })).toBe(true);
    expect(isFixedFolder('/konbi/Clients', { code: 'forbidden' })).toBe(false);   // another refusal
    expect(isFixedFolder('/Mine', { code: 'exists' })).toBe(false);
  });
});
