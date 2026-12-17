// @vitest-environment jsdom
// The Drive page as a whole, against a fake SFTPGo: browsing with the keys, the pane for a
// file without a preview, a tap without room for the pane, the full view's arrows.
import { resetPlayer } from '../src/lib/player.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createElement as h, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { fakeDrive } from '../test-utils/fake-drive.mjs';
import { setApi } from '../src/lib/host.js';
import { FilesPage } from '../src/ui/files-page.js';
import { UploadDialog } from '../src/ui/upload-dialog.js';
import { createClient } from '../src/lib/client.js';
import { readTags } from '../src/lib/id3.js';
import { forgetSongs } from '../src/lib/song-urls.js';

const O = 'https://files.example.com';
const NAMES = ['a.txt', 'b.zip', 'c.png'];
let width = 1200;
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
afterEach(() => { cleanup(); width = 1200; resetPlayer(); forgetSongs(); });

function start(path, { dirs = {}, shared = null, mounts = null, usage = null, file = null } = {}) {
  document.dispatchEvent(new Event('pointerdown'));          // a page is opened by a click, not by the arrow keys
  let show;
  const at = { path };
  const api = fakeApi({ handlers: {
    'proxy.accounts': async () => [{ credentialId: 'sftpgo', connected: true, origin: O }, ...(shared || mounts || usage ? [{ credentialId: 'projects', connected: true, origin: 'https://k.example.com' }] : [])],
    'config.get': async () => ({ serverUrl: O }),
    'proxy.fetch': async (_c, url) => {
      const u = new URL(url);
      const p = u.searchParams.get('path');
      if (_c === 'projects' && mounts && u.pathname === '/drive/mounts') return { status: 200, ok: true, headers: {}, body: JSON.stringify(mounts) };
      if (_c === 'projects' && usage && u.pathname === '/drive/usage') return { status: 200, ok: true, headers: {}, body: JSON.stringify(usage) };
      if (_c === 'projects') return u.pathname === '/drive/shared' && shared ? { status: 200, ok: true, headers: {}, body: JSON.stringify(shared) } : { status: 404, ok: false, headers: {}, body: '{}' };
      if (u.pathname.endsWith('/dirs') && dirs[p]) return { status: 200, ok: true, headers: {}, body: dirs[p].map((name) => ({ name, mode: name.includes('.') ? 420 : 2147484141, size: 5, last_modified: '2026-12-01T10:00:00Z' })) };
      if (u.pathname.endsWith('/shares')) return { status: 200, ok: true, headers: {}, body: [] };
      if (u.pathname.endsWith('/dirs')) {
        if (p !== '/') return { status: 404, ok: false, headers: {}, body: '' };
        return { status: 200, ok: true, headers: {}, body: NAMES.map((name) => ({ name, mode: 420, size: 5, last_modified: '2026-12-01T10:00:00Z' })) };
      }
      return { status: 200, ok: true, headers: {}, body: file ? file.buffer : new TextEncoder().encode('hello').buffer };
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
  it('shows the cover held by a song\'s file (F35)', async () => {
    const t = (x) => [...x].map((c) => c.charCodeAt(0));
    const ss = (n) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
    const apic = [0, ...t('image/jpeg'), 0, 3, 0, 0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];
    const frame = [...t('APIC'), ...ss(apic.length), 0, 0, ...apic];
    const song = Uint8Array.from([...t('ID3'), 4, 0, 0, ...ss(frame.length), ...frame, 0xff, 0xfb, 0, 0]);
    start('cover.mp3', { file: song, dirs: { '/': ['cover.mp3'] } });
    expect((await screen.findByTestId('drive-cover')).getAttribute('src')).toBe('blob:x');
  });
  it('edits a song\'s info and writes the file back (F38)', async () => {
    const { api } = start('one.mp3', { file: Uint8Array.from([0xff, 0xfb, 0, 0, 0]), dirs: { '/': ['one.mp3'] } });
    fireEvent.click(await screen.findByRole('button', { name: /tags\.edit/ }, { timeout: 5000 }));   // the whole suite is slow here
    const form = await screen.findByTestId('drive-tags');
    fireEvent.change(within(form).getByLabelText('tags.title'), { target: { value: 'Hello' } });
    fireEvent.submit(form);
    await waitFor(() => expect(screen.queryByTestId('drive-tags')).toBe(null));
    const sent = api.calls('proxy.fetch').filter((c) => c.args[1].includes('/files/upload')).map((c) => c.args[2].body);
    expect(sent).toHaveLength(1);
    expect(readTags(sent[0]).title).toBe('Hello');
    expect([...sent[0].slice(-5)]).toEqual([0xff, 0xfb, 0, 0, 0]);
  });
  it('plays sound with the browser\'s player, and lists the folder\'s songs', async () => {
    const played = [];
    HTMLMediaElement.prototype.play = function play() { played.push(this.getAttribute('aria-label')); return Promise.resolve(); };
    const { at } = start('one.mp3', { dirs: { '/': ['notes.txt', 'one.mp3', 'two.mp3', 'three.mp3'] } });
    const player = await screen.findByTestId('drive-audio');
    expect(player.getAttribute('src')).toBe('blob:x');
    expect(player.hasAttribute('autoplay')).toBe(true);        // starts when the file is opened
    expect(await screen.findByTestId('drive-bars')).toBeTruthy();   // the bars under the name (F35)
    expect(screen.queryByTestId('drive-cover')).toBeNull();        // no picture in this file
    const list = await screen.findByTestId('drive-songs');
    const names = () => [...list.querySelectorAll('button')].map((b) => b.textContent);
    expect(names()).toEqual(['one.mp3', 'three.mp3', 'two.mp3']);
    expect(played).toEqual([]);
    fireEvent.click(within(list).getByRole('button', { name: /two\.mp3/ }));
    await waitFor(() => expect(played).toEqual(['two.mp3']));
    expect(at.path).toBe('two.mp3');
  });
  it('does not start what the arrow keys bring up, and Space plays and pauses (F36)', async () => {
    const calls = [];
    HTMLMediaElement.prototype.play = function play() { calls.push('play'); Object.defineProperty(this, 'paused', { configurable: true, value: false }); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function pause() { calls.push('pause'); Object.defineProperty(this, 'paused', { configurable: true, value: true }); };
    start('one.mp3', { dirs: { '/': ['notes.txt', 'one.mp3', 'two.mp3'] } });
    const player = await screen.findByTestId('drive-audio');
    expect(player.hasAttribute('autoplay')).toBe(true);                // opened as a click does
    fireEvent.keyDown(document.body, { key: ' ' });
    fireEvent.keyDown(document.body, { key: ' ' });
    expect(calls).toEqual(['play', 'pause']);
    cleanup(); resetPlayer();
    start('two.mp3', { dirs: { '/': ['notes.txt', 'one.mp3', 'two.mp3'] } });
    fireEvent.keyDown(document, { key: 'ArrowDown' });                // a song brought up by the arrow keys
    expect((await screen.findByTestId('drive-audio')).hasAttribute('autoplay')).toBe(false);
  });
  it('goes on to the next song when one ends, and stops after the last', async () => {
    const played = [];
    HTMLMediaElement.prototype.play = function play() { played.push(this.getAttribute('aria-label')); return Promise.resolve(); };
    const { at } = start('~view/a.mp3', { dirs: { '/': ['a.mp3', 'b.mp3'] } });
    await screen.findByTestId('drive-songs');
    fireEvent.ended(screen.getByTestId('drive-audio'));
    await waitFor(() => expect(played).toEqual(['b.mp3']));
    expect(at.path).toBe('~view/b.mp3');
    await screen.findByTestId('drive-songs');
    fireEvent.ended(screen.getByTestId('drive-audio'));
    expect(at.path).toBe('~view/b.mp3');
  });
  it('fetches the next songs ahead and goes on with the same player (F39)', async () => {
    const played = [];
    let made = 0;
    HTMLMediaElement.prototype.play = function play() { played.push(this.getAttribute('src')); return Promise.resolve(); };
    const { api, at } = start('~view/a.mp3', { dirs: { '/': ['a.mp3', 'b.mp3', 'c.mp3', 'd.mp3'] } });
    URL.createObjectURL = () => `blob:${++made}`;
    const got = () => api.calls('proxy.fetch').filter((c) => c.args[1].includes('/user/files?') && !JSON.stringify(c.args).includes('bytes=')).map((c) => new URL(c.args[1]).searchParams.get('path'));   // not the list's reading of tags
    const player = await screen.findByTestId('drive-audio');
    await waitFor(() => expect(got()).toEqual(expect.arrayContaining(['/b.mp3', '/c.mp3'])));
    expect(got()).not.toContain('/d.mp3');
    await waitFor(() => expect(made).toBe(3));
    const first = player.getAttribute('src');
    fireEvent.ended(player);
    expect(player.getAttribute('src')).not.toBe(first);          // at once, before anything is fetched
    expect(played[0]).toBe(player.getAttribute('src'));
    await waitFor(() => expect(at.path).toBe('~view/b.mp3'));
    await waitFor(() => expect(player.getAttribute('aria-label')).toBe('b.mp3'));
    expect(screen.getByTestId('drive-audio')).toBe(player);      // the same element
    await waitFor(() => expect(got()).toContain('/d.mp3'));
    expect(got().filter((p) => p === '/b.mp3')).toHaveLength(1);
  });
  it('shows the details of a song the browser can\'t play', async () => {
    start('song.mp3', { dirs: { '/': ['song.mp3'] } });
    const player = await screen.findByTestId('drive-audio');
    expect(screen.queryByTestId('drive-songs')).toBe(null);
    fireEvent.error(player);
    await waitFor(() => expect(screen.getByTestId('file-info').textContent).toContain('view.cantPlay'));
  });
  it('has the folder\'s figures under the list, and the space with konbi\'s service', async () => {
    start('', { usage: { used: 950, quota: 1000, files: 3 } });
    await waitFor(() => expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('95'));
    expect(screen.getByTestId('status-space').textContent).toContain('Almost full');
    await waitFor(() => expect(screen.getByTestId('status-count').textContent).toContain('3 items'));
  });
  it('has the folder\'s figures alone without the service', async () => {
    start('');
    await waitFor(() => expect(screen.getByTestId('status-count').textContent).toContain('3 items'));
    expect(screen.queryByRole('progressbar')).toBe(null);
  });
  it('opens the photo editor on a picture, and leaves it without a question when nothing changed', async () => {
    globalThis.createImageBitmap = async () => ({ width: 400, height: 300, close() {} });
    const was = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
    try {
      start('c.png');
      fireEvent.click(await screen.findByRole('button', { name: 'img.menu' }, { timeout: 5000 }));   // the whole suite is slow here
      await waitFor(() => expect(screen.getByRole('menuitem', { name: /img\.retouch/ })).toBeTruthy(), { timeout: 5000 });
      expect(screen.getAllByRole('button', { name: 'img.menu' })).toHaveLength(1);
      fireEvent.click(screen.getByRole('menuitem', { name: /img\.retouch/ }));
      await waitFor(() => expect(screen.getByTestId('photo-size').textContent).toBe('400 × 300'));
      const save = screen.getByRole('button', { name: /Save a copy/ });
      expect(save.disabled).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Rotate right' }));
      expect(screen.getByTestId('photo-size').textContent).toBe('300 × 400');
      expect(save.disabled).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: 'Undo all changes' }));
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByTestId('photo-editor')).toBe(null));
    } finally { HTMLCanvasElement.prototype.getContext = was; delete globalThis.createImageBitmap; }
  });
  for (const [tool, pressed] of [['crop', null], ['rotate', 'Rotate right'], ['flip', 'Mirror left–right']]) {
    it(`opens the editor on ${tool}, with no form, from the list (konbi/infra#88)`, async () => {
      globalThis.createImageBitmap = async () => ({ width: 400, height: 300, close() {} });
      const was = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
      try {
        start('');
        fireEvent.click(await screen.findByRole('checkbox', { name: 'c.png' }));
        const bar = within(screen.getByTestId('selected-count').closest('[role="toolbar"]'));
        fireEvent.click(bar.getByRole('button', { name: 'img.menu' }));
        fireEvent.click(bar.getByRole('menuitem', { name: `img.tool.${tool}` }));
        await waitFor(() => expect(screen.getByTestId('photo-size').textContent).toBe('400 × 300'), { timeout: 5000 });
        expect(screen.getByTestId('photo-hint').textContent).toBeTruthy();
        expect(screen.queryByRole('checkbox', { name: /img\.replace/ })).toBe(null);
        if (pressed) expect(screen.getByRole('button', { name: pressed }).getAttribute('aria-pressed')).toBe('true');
        else await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('crop-box')));
      } finally { HTMLCanvasElement.prototype.getContext = was; delete globalThis.createImageBitmap; }
    });
  }
  it('has one Image button on a ticked picture, none with another file (F54)', async () => {
    start('');
    const tick = async (name) => fireEvent.click(await screen.findByRole('checkbox', { name }));
    // The selection bar alone: in this kit a tick also opens the row, and an open picture has its own button.
    const bar = () => within(screen.getByTestId('selected-count').closest('[role="toolbar"]'));
    await tick('b.zip');
    expect(bar().queryByRole('button', { name: 'img.menu' })).toBe(null);
    await tick('b.zip');
    await tick('c.png');
    fireEvent.click(bar().getByRole('button', { name: 'img.menu' }));
    expect(bar().getAllByRole('menuitem').map((i) => i.textContent)).toEqual(
      ['retouch', 'tool.crop', 'tool.rotate', 'tool.flip', 'tool.resize', 'tool.convert', 'tool.compress', 'tool.strip'].map((k) => `img.${k}`));
    await tick('a.txt');                                        // a picture and another file
    expect(bar().queryByRole('button', { name: 'img.menu' })).toBe(null);
  });
  it('opens the photo editor from the list\'s Image button (F54)', async () => {
    globalThis.createImageBitmap = async () => ({ width: 400, height: 300, close() {} });
    const was = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
    try {
      start('');
      fireEvent.click(await screen.findByRole('checkbox', { name: 'c.png' }));
      const bar = within(screen.getByTestId('selected-count').closest('[role="toolbar"]'));
      fireEvent.click(bar.getByRole('button', { name: 'img.menu' }));
      fireEvent.click(bar.getByRole('menuitem', { name: /img\.retouch/ }));
      await waitFor(() => expect(screen.getByTestId('photo-size').textContent).toBe('400 × 300'), { timeout: 5000 });
    } finally { HTMLCanvasElement.prototype.getContext = was; delete globalThis.createImageBitmap; }
  });
  it('gives network folders a section of their own in the menu, out of one\'s own folders', async () => {
    start('', { dirs: { '/': ['NAS', 'Mine'] }, mounts: [{ id: 'n', name: 'NAS', path: '/NAS' }] });
    const tree = await screen.findByRole('tree', { name: 'app.network' });
    const icon = tree.querySelector('[data-path="/NAS"] [data-icon="server"]').parentElement;
    expect(icon.style.color).toContain('--color-info');
    // The fake server has no listing for it: it doesn't answer, and its icon says so (konbi/infra#79).
    await waitFor(() => expect(tree.querySelector('[data-path="/NAS"] [data-testid="network-offline"]').getAttribute('aria-label')).toBe('network.offline'), { timeout: 5000 });
    expect(tree.querySelector('[data-path="/NAS"] [data-icon="server"]')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('tree', { name: 'app.home' }).querySelector('[data-path="/NAS"]')).toBe(null));
    expect(within(screen.getByTestId('drive-list')).queryByText('NAS')).toBe(null);
  });
  it('keeps section headings to words, icons on the entries', async () => {
    start('', { dirs: { '/': ['NAS', 'Mine'] }, mounts: [{ id: 'n', name: 'NAS', path: '/NAS' }] });
    const tree = await screen.findByRole('tree', { name: 'app.network' });
    expect(screen.queryAllByTestId('section-icon')).toEqual([]);
    expect(screen.getByRole('button', { name: 'help.title' }).querySelector('[data-icon]')).toBeTruthy();
    expect(tree.querySelector('[data-path="/NAS"] [data-icon="server"]')).toBeTruthy();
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
  it('drops the columns where the list is narrow: date and size go under the name', async () => {
    const row = async () => (await screen.findByText('a.txt')).closest('[role="listitem"]').textContent;
    start('');
    expect(await row()).not.toContain(' · ');
    cleanup();
    width = 650;                                           // half a screen
    start('');
    expect(await row()).toContain(' · ');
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

describe('Drive going through pictures (F37)', () => {
  it('goes from a picture to the next picture only', async () => {
    const dirs = { '/': ['a.png', 'b.zip', 'c.png', 'notes.txt', 'd.png'] };
    const { at } = start('~view/c.png', { dirs });
    await waitFor(() => expect(screen.getByTestId('view-place')).toBeTruthy());
    press('ArrowRight');
    await waitFor(() => expect(at.path).toBe('~view/d.png'));
    press('ArrowRight');
    expect(at.path).toBe('~view/d.png');                                                          // the last picture
    press('ArrowLeft'); await waitFor(() => expect(at.path).toBe('~view/c.png'));
    press('ArrowLeft'); await waitFor(() => expect(at.path).toBe('~view/a.png'));                 // b.zip is skipped
  });
});

describe('Drive with files that change', () => {
  const open = (tree, path = '', opts = {}, more = {}) => {
    const drive = fakeDrive(tree, opts);
    let show; const at = { path };
    const api = fakeApi({ handlers: drive.handlers({ 'ui.openPage': async (_id, next) => { at.path = next; act(() => show(next)); return true; }, 'ui.confirm': async () => true, ...more }) });
    setApi(api);
    function Tab() { const [p, set] = useState(path); show = set; return h(FilesPage, { path: p }); }
    render(h(Tab));
    return { api, at, drive };
  };
  const tick = (name) => fireEvent.click(screen.getByRole('checkbox', { name }));
  const names = () => [...screen.getByRole('list', { name: 'browser.location' }).querySelectorAll('[role="listitem"]')].map((r) => r.querySelector('span').textContent);

  it('ticks several and deletes them', async () => {
    const { drive } = open({ '/a.txt': '1', '/b.txt': '2', '/c.txt': '3' });
    await screen.findByText('c.txt');
    tick('a.txt'); tick('c.txt');
    expect(screen.getByTestId('selected-count').textContent).toBe('select.count');
    fireEvent.click(screen.getByRole('button', { name: 'files.delete' }));
    await waitFor(() => expect(names()).toEqual(['b.txt']));
    expect(screen.queryByTestId('selected-count')).toBe(null);
    expect(drive.paths()).toEqual(['/b.txt']);
  });
  it('moves the ticked rows to the chosen folder', async () => {
    const { drive, api } = open({ '/a': '1', '/b': '2', '/Done/a': 'there' }, '', {}, { 'ui.openDialog': async () => ({ folder: '/Done' }) });
    await screen.findByRole('checkbox', { name: 'b' });
    tick('a'); tick('b');
    fireEvent.click(screen.getByRole('button', { name: 'select.move' }));
    await waitFor(() => expect(drive.paths()).toEqual(['/Done', '/Done/a', '/Done/a (2)', '/Done/b']));
    expect(api.calls('ui.openDialog')[0].args[0].extraProps).toMatchObject({ view: 'folder', verb: 'move', items: [{ path: '/a' }, { path: '/b' }] });
    expect(drive.text('/Done/a')).toBe('there');
  });
  it('sorts by its column headers, and back again', async () => {
    open({ '/a': '1', '/b': '222' });
    await screen.findByRole('checkbox', { name: 'b' });
    expect(screen.queryByRole('button', { name: 'sort.button' })).toBe(null);
    const header = screen.getByRole('group', { name: 'sort.button' });
    expect(within(header).getByRole('button', { name: 'sort.name.asc' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(within(header).getByRole('button', { name: 'files.size' }));
    await waitFor(() => expect(names()).toEqual(['b', 'a']));
    fireEvent.click(within(header).getByRole('button', { name: 'sort.size.desc' }));
    await waitFor(() => expect(names()).toEqual(['a', 'b']));
  });
});

describe('folder upload', () => {
  it('keeps what is inside, under a free name', async () => {
    const drive = fakeDrive({ '/site/old': 'o' });
    const api = fakeApi({ handlers: drive.handlers() });
    render(h(UploadDialog, { api, client: createClient(api, O), onResult: () => {}, folder: '/' }));
    const file = (path, text) => ({ name: path.split('/').pop(), size: text.length, webkitRelativePath: path, arrayBuffer: async () => new TextEncoder().encode(text).buffer });
    fireEvent.change(screen.getByTestId('drive-folder-input'), { target: { files: [file('site/index.html', 'i'), file('site/css/.keep', 'k')] } });
    await waitFor(() => expect(drive.text('/site (2)/css/.keep')).toBe('k'));
    expect(drive.text('/site (2)/index.html')).toBe('i');
    expect(drive.text('/site/old')).toBe('o');
  });
});

describe('the search box', () => {
  it('searches own, shared and network folders in the list\'s place', async () => {
    const drive = fakeDrive({ '/report.txt': '1', '/NAS/deep/report-net.txt': '2', '/Team/x': '3' }, { mounts: [{ id: 'n', path: '/NAS' }], shared: [{ name: 'Team', path: '/Team' }] });
    const inner = drive.fetch;
    const asked = [];
    const fetch = async (c, url, init) => {
      if (c === 'projects' && url.includes('/drive/search')) { asked.push(url); return { status: 200, ok: true, headers: {}, body: JSON.stringify({ results: [{ path: '/Team/report-team.txt', name: 'report-team.txt', dir: false, size: 1, modified: 0 }], more: false }) }; }
      return inner(c, url, init);
    };
    const api = fakeApi({ handlers: drive.handlers({ 'proxy.fetch': fetch }) });
    setApi(api);
    render(h(FilesPage, { path: '' }));
    const box = await screen.findByRole('searchbox', { name: 'search.title' });
    fireEvent.change(box, { target: { value: 'report' } });
    const found = await screen.findByTestId('search-results');
    await waitFor(() => expect(found.textContent).toContain('report-net.txt'));
    await waitFor(() => expect(found.textContent).toContain('report-team.txt'));
    expect(found.textContent).toContain('search.network · NAS/deep');
    expect(found.textContent).toContain('search.shared · Team');
    expect([...found.querySelectorAll('[role="listitem"]')][0].textContent).toContain('report.txt');
    expect(asked).toHaveLength(1);
    fireEvent.change(box, { target: { value: '' } });
    expect(screen.queryByTestId('search-results')).toBe(null);
  });
});
