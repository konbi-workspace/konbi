// @vitest-environment jsdom
// Tags (SPEC F42): the dialog on one and several items, the chips, a tag's page, moves that
// keep tags, and nothing at all when the service has no tags.
import { afterEach, describe, expect, it } from 'vitest';
import * as React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { createClient } from '../src/lib/client.js';
import { moveItem } from '../src/lib/shared.js';
import { DRAG_TYPE, takeProps } from '../src/lib/dnd.js';
import { useTags } from '../src/lib/tags.js';
import { parseRoute } from '../src/lib/routes.js';
import { TagEditDialog, TagsDialog } from '../src/ui/tags-dialog.js';
import { TagsView } from '../src/ui/tags-page.js';
import { BrowserList } from '../src/ui/browser.js';
import { TagChips } from '../src/ui/tag-chips.js';

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
afterEach(cleanup);
const res = (status, body = {}) => ({ status, ok: status < 300, headers: {}, body: JSON.stringify(body) });
const CLIENT = { id: 'aaaaaaaaaaaa', name: 'Client', color: '#2563eb', group: null, count: 1 };
const PLAN = { id: 'bbbbbbbbbbbb', name: 'Plan', color: '#16a34a', group: 'team', count: 0 };

function server({ status = 200 } = {}) {
  const calls = [];
  const api = fakeApi({
    translations: manifest.locales,
    handlers: {
      'ui.confirm': async () => true,
      'proxy.accounts': async () => [{ credentialId: 'projects', connected: true, origin: 'https://k/' }],
      'proxy.fetch': async (credential, url, init) => {
        if (credential !== 'projects') return res(201);
        const path = url.replace('https://k', '');
        calls.push(`${init.method} ${path}${init.body ? ' ' + init.body : ''}`);
        if (path === '/drive/mounts' || path === '/drive/shared') return res(200, []);
        if (path === '/drive/shares') return res(200, { owned: [], received: [] });
        if (status !== 200) return res(status, { error: 'not found' });
        if (path === '/drive/tags' && init.method === 'GET') return res(200, { tags: [CLIENT, PLAN], groups: ['team'] });
        if (path === '/drive/tags') return res(201, { id: 'cccccccccccc' });
        if (path.startsWith('/drive/tags/in')) return res(200, { items: { 'a.txt': [CLIENT.id] } });
        if (path.startsWith('/drive/tags/items')) return res(200, { items: [{ path: '/dir/a.txt', name: 'a.txt', dir: false, size: 3, modified: 0 }] });
        return res(200, { ok: true });
      },
    },
  });
  return { api, calls };
}
const ITEMS = [{ path: '/a.txt', name: 'a.txt' }, { path: '/b.txt', name: 'b.txt' }];

describe('the tags dialog', () => {
  it('ticks what all carry, says what only some do, and tags them all', async () => {
    const { api, calls } = server();
    render(React.createElement(TagsDialog, { api, onResult: () => {}, items: ITEMS }));
    const box = await screen.findByRole('checkbox', { name: 'Client' });
    expect(box.getAttribute('aria-checked') ?? String(box.checked)).toBe('false');
    expect(screen.getByText('On 1 of 2')).toBeTruthy();
    await act(async () => { fireEvent.click(box); });
    await waitFor(() => expect(calls).toContain(`POST /drive/tags/apply {"paths":["/a.txt","/b.txt"],"add":["${CLIENT.id}"]}`));
  });
  it('makes a new tag and puts it on the items', async () => {
    const { api, calls } = server();
    render(React.createElement(TagsDialog, { api, onResult: () => {}, items: ITEMS.slice(0, 1) }));
    fireEvent.change(await screen.findByPlaceholderText('Name'), { target: { value: 'Urgent' } });
    await act(async () => { fireEvent.click(screen.getByText('Create')); });
    await waitFor(() => expect(calls).toContain('POST /drive/tags/apply {"paths":["/a.txt"],"add":["cccccccccccc"]}'));
    expect(calls).toContain('POST /drive/tags {"name":"Urgent","color":"#2563eb"}');
  });
});

describe('a new tag from the menu', () => {
  it('is made for me or for one of my groups', async () => {
    const { api, calls } = server();
    render(React.createElement(TagEditDialog, { api, onResult: () => {}, groups: ['team'] }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Urgent' } });
    await act(async () => { fireEvent.click(screen.getByText('Create')); });
    await waitFor(() => expect(calls).toContain('POST /drive/tags {"name":"Urgent","color":"#2563eb"}'));
  });
});

describe('a tag', () => {
  it('has its own page listing what carries it, and can be removed from an item', async () => {
    expect(parseRoute(`~tags/${CLIENT.id}`)).toEqual({ kind: 'tags', id: CLIENT.id });
    const { api, calls } = server();
    render(React.createElement(TagsView, { api, id: CLIENT.id, tags: { available: true, tags: [CLIENT], groups: [] } }));
    expect(await screen.findByText('a.txt')).toBeTruthy();
    expect(screen.getByText('dir')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove the tag from a.txt' })); });
    expect(calls).toContain(`POST /drive/tags/apply {"paths":["/dir/a.txt"],"remove":["${CLIENT.id}"]}`);
  });
  it('shows two chips, then how many more', () => {
    render(React.createElement(TagChips, { tags: [CLIENT, PLAN, { id: 'd', name: 'Third', color: '#000000' }] }));
    expect(screen.getByText('Client')).toBeTruthy();
    expect(screen.queryByText('Third')).toBeNull();
    expect(screen.getByText('+1')).toBeTruthy();
  });
});

describe('the list', () => {
  it('has a column for tags', () => {
    const { api } = server();
    const entry = { path: '/a.txt', name: 'a.txt', isDir: false, size: 3, modified: 0 };
    const browser = { shown: [entry], loading: false, error: null, filter: '' };
    render(React.createElement(BrowserList, { api, browser, mode: 'manage', columns: true, sort: { key: 'name' }, onSort: () => {}, tagsOf: new Map([['/a.txt', [CLIENT]]]), tagColumn: true }));
    expect(screen.getByText('Tags')).toBeTruthy();
    expect(screen.getByText('Client').closest('[data-testid="tags"]')).toBeTruthy();
  });
});

describe('moves and older services', () => {
  it('tells the service what Drive moved', async () => {
    const { api, calls } = server();
    await moveItem(api, createClient(api, 'https://files'), '/a.txt', '/dir/a.txt');
    expect(calls).toContain('POST /drive/tags/moved {"from":"/a.txt","to":"/dir/a.txt"}');
  });
  it('shows nothing about tags when the service refuses them', async () => {
    const { api } = server({ status: 403 });
    const { result } = renderHook(() => useTags(api));
    await act(async () => {});
    expect(result.current.available).toBe(false);
  });
});

describe('select all and dropping on a tag', () => {
  it('has a box that ticks every row, then none', () => {
    const { api } = server();
    const listed = [];
    const rows = [{ path: '/a.txt', name: 'a.txt', isDir: false, size: 1, modified: 0 }, { path: '/b', name: 'b', isDir: true, modified: 0 }];
    const browser = { shown: rows, entries: rows, loading: false, error: null, filter: '' };
    const props = { api, browser, mode: 'manage', columns: true, onMarkAll: (l) => listed.push(l.length), onMark: () => {}, sort: { key: 'name' }, onSort: () => {}, onNavigate: () => {} };
    const view = render(React.createElement(BrowserList, { ...props, marked: new Set() }));
    fireEvent.click(view.getByRole('checkbox', { name: 'Select all' }));
    view.rerender(React.createElement(BrowserList, { ...props, marked: new Set(['/a.txt', '/b']) }));
    expect(view.getByRole('checkbox', { name: 'Select all' }).checked).toBe(true);
    fireEvent.click(view.getByRole('checkbox', { name: 'Select all' }));
    expect(listed).toEqual([2, 0]);
  });
  it('gives the dragged item to the tag it is dropped on', () => {
    const taken = [];
    const handlers = takeProps((path) => taken.push(path), () => {});
    handlers.onDrop({ dataTransfer: { types: [DRAG_TYPE], getData: () => '/dir/a.txt' }, preventDefault() {}, stopPropagation() {} });
    handlers.onDrop({ dataTransfer: { types: ['Files'], getData: () => '' }, preventDefault() {}, stopPropagation() {} });
    expect(taken).toEqual(['/dir/a.txt']);
  });
});
