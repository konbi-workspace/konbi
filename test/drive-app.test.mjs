// @vitest-environment jsdom
// The Drive page as a whole, against a fake SFTPGo: browsing with the keys, the pane for a
// file without a preview, a tap without room for the pane, the full view's arrows.
import { afterEach, describe, expect, it } from 'vitest';
import { createElement as h, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { setApi } from '../src/lib/host.js';
import { FilesPage } from '../src/ui/files-page.js';

const O = 'https://files.example.com';
const NAMES = ['a.txt', 'b.zip', 'c.png'];
let width = 1200;
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
afterEach(() => { cleanup(); width = 1200; });

function start(path, { dirs = {}, shared = null, mounts = null } = {}) {
  let show;
  const at = { path };
  const api = fakeApi({ handlers: {
    'proxy.accounts': async () => [{ credentialId: 'sftpgo', connected: true, origin: O }, ...(shared || mounts ? [{ credentialId: 'projects', connected: true, origin: 'https://k.example.com' }] : [])],
    'config.get': async () => ({ serverUrl: O }),
    'proxy.fetch': async (_c, url) => {
      const u = new URL(url);
      const p = u.searchParams.get('path');
      if (_c === 'projects' && mounts && u.pathname === '/drive/mounts') return { status: 200, ok: true, headers: {}, body: JSON.stringify(mounts) };
      if (_c === 'projects') return u.pathname === '/drive/shared' && shared ? { status: 200, ok: true, headers: {}, body: JSON.stringify(shared) } : { status: 404, ok: false, headers: {}, body: '{}' };
      if (u.pathname.endsWith('/dirs') && dirs[p]) return { status: 200, ok: true, headers: {}, body: dirs[p].map((name) => ({ name, mode: name.includes('.') ? 420 : 2147484141, size: 5, last_modified: '2026-12-01T10:00:00Z' })) };
      if (u.pathname.endsWith('/shares')) return { status: 200, ok: true, headers: {}, body: [] };
      if (u.pathname.endsWith('/dirs')) {
        if (p !== '/') return { status: 404, ok: false, headers: {}, body: '' };
        return { status: 200, ok: true, headers: {}, body: NAMES.map((name) => ({ name, mode: 420, size: 5, last_modified: '2026-12-01T10:00:00Z' })) };
      }
      return { status: 200, ok: true, headers: {}, body: new TextEncoder().encode('hello').buffer };
    },
    'ui.openPage': async (_id, next) => { at.path = next; act(() => show(next)); return true; },
  } });
  setApi(api);
  URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
  Range.prototype.getClientRects = () => []; Range.prototype.getBoundingClientRect = () => new DOMRect();   // for the text editor; jsdom has no layout
  function Tab() { const [p, set] = useState(path); show = set; return h(FilesPage, { path: p }); }
  render(h(Tab));
  return { api, at };
}
const press = (key) => fireEvent.keyDown(document.body, { key });

describe('Drive', () => {
  it('opens a shared folder in the menu while browsing inside it', async () => {
    const { at } = start('Site', { shared: [{ name: 'Site', path: '/Site' }], dirs: { '/': ['Site', 'Mine'], '/Site': ['content', 'themes'], '/Site/content': ['docs'] } });
    const tree = await screen.findByRole('tree', { name: 'app.sharedWithMe' });
    const rows = () => [...tree.querySelectorAll('[role="treeitem"]')].map((r) => `${r.getAttribute('data-path')}${r.getAttribute('aria-selected') === 'true' ? '*' : ''}`);
    await waitFor(() => expect(rows()).toEqual(['/Site*', '/Site/content', '/Site/themes']));
    fireEvent.click(tree.querySelector('[data-path="/Site/content"] button:last-child'));
    await waitFor(() => expect(at.path).toBe('Site/content'));
    // The current folder is highlighted; its chevron opens it, as under Home.
    await waitFor(() => expect(rows()).toEqual(['/Site', '/Site/content*', '/Site/themes']));
    fireEvent.click(tree.querySelector('[data-path="/Site/content"] button'));
    await waitFor(() => expect(rows()).toEqual(['/Site', '/Site/content*', '/Site/content/docs', '/Site/themes']));
    expect(screen.getByRole('tree', { name: 'app.home' }).querySelector('[data-path="/Site"]')).toBe(null);
    cleanup();
    start('Site/content/docs', { shared: [{ name: 'Site', path: '/Site' }], dirs: { '/': ['Site', 'Mine'], '/Site': ['content'], '/Site/content': ['docs'], '/Site/content/docs': [] } });
    const again = await screen.findByRole('tree', { name: 'app.sharedWithMe' });
    await waitFor(() => expect(again.querySelector('[data-path="/Site/content/docs"][aria-selected="true"]')).toBeTruthy());
  });
  it('goes through the files with the arrows, and Escape closes the pane', async () => {
    const { at } = start('a.txt');
    await waitFor(() => expect(screen.getByTestId('drive-text-editor').querySelector('.cm-content').textContent).toBe('hello'));
    press('ArrowDown');
    await waitFor(() => expect(screen.getByTestId('file-info').textContent).toContain('b.zip'));
    expect(at.path).toBe('b.zip');
    press('ArrowDown');
    await waitFor(() => expect(screen.getByTestId('image-controls')).toBeTruthy());
    expect(at.path).toBe('c.png');
    press('Escape');
    await waitFor(() => expect(screen.queryByTestId('drive-pane')).toBe(null));
    expect(at.path).toBe('');
  });
  it('plays sound in the pane, and shows the details of what the browser can\'t play', async () => {
    start('song.mp3', { dirs: { '/': ['song.mp3'] } });
    const player = await screen.findByTestId('drive-audio');
    expect(player.getAttribute('src')).toBe('blob:x');
    expect(player.hasAttribute('autoplay')).toBe(false);
    fireEvent.error(player);
    await waitFor(() => expect(screen.getByTestId('file-info').textContent).toContain('view.cantPlay'));
  });
  it('gives a network folder the same icon colour in the list as in the menu', async () => {
    start('', { dirs: { '/': ['NAS', 'Mine'] }, mounts: [{ id: 'n', name: 'NAS', path: '/NAS' }] });
    const icon = await screen.findByTestId('network-icon');
    const menu = screen.getByRole('tree', { name: 'app.home' }).querySelector('[data-path="/NAS"] [data-icon="server"]').parentElement;
    expect(icon.style.color).toBe(menu.style.color);
    expect(icon.style.color).toContain('--color-info');
  });
  it('opens the file full size on a click where there is no room for the pane', async () => {
    width = 380;
    const { at } = start('');
    fireEvent.click(await screen.findByText('b.zip'));
    await waitFor(() => expect(screen.getByTestId('file-info')).toBeTruthy());
    expect(at.path).toBe('~view/b.zip');
    fireEvent.click(screen.getByRole('button', { name: 'editor.close' }));
    await waitFor(() => expect(at.path).toBe(''));
  });
  it('has the folder\'s previous and next file in the full view', async () => {
    const { at } = start('~view/a.txt');
    await waitFor(() => expect(screen.getByTestId('view-place')).toBeTruthy());
    press('ArrowDown');
    expect(at.path).toBe('~view/a.txt');
    press('ArrowRight');
    await waitFor(() => expect(at.path).toBe('~view/b.zip'));
    fireEvent.click(screen.getByRole('button', { name: 'view.next' }));
    await waitFor(() => expect(at.path).toBe('~view/c.png'));
    press('Escape');
    await waitFor(() => expect(at.path).toBe('c.png'));
  });
});
