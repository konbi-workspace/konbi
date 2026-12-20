// @vitest-environment jsdom
import { createElement as h, act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@plugin-host/ui', () => import('./kit.js'));
const { activate } = await import('../src/index.js');
const { setApi } = await import('../src/lib/host.js');
const { PodcastsPage } = await import('../src/ui/page.js');
const { parseRoute, routePath } = await import('../src/lib/route.js');
const player = await import('../src/lib/player.js');
const { resetShellHeader } = await import('../src/lib/shell-header.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
URL.createObjectURL = () => 'blob:x';
URL.revokeObjectURL = () => {};
window.HTMLMediaElement.prototype.play = () => Promise.resolve();
window.HTMLMediaElement.prototype.pause = () => {};

const shows = { shows: [{ id: 3, title: 'A Show', unplayed: 1 }], latest: [{ id: 9, show: 3, showTitle: 'A Show', title: 'Episode nine', at: 1790000000, pos: 120, done: false }] };
const directory = { categories: [{ name: 'Tech', count: 1 }], items: [{ id: 'x', url: 'https://a.test/feed', name: 'Listed', about: 'about' }], more: [] };

function fake(answers = {}, connected = true) {
  const calls = [];
  const all = { 'GET /podcasts': [200, shows], 'GET /explore': [200, directory], 'POST /podcasts': [200, { result: 'added' }], 'POST /podcast/state': [200, { ok: true }], ...answers };
  const api = {
    i18n: { t: (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k), locale: 'fr' },
    ui: { setPages: vi.fn(), openPage: vi.fn(), openExternalUrl: vi.fn() },
    proxy: {
      accounts: async () => (connected ? [{ credentialId: 'service', connected: true, origin: 'http://news-service:8000/' }] : []),
      fetch: async (_id, url, init) => {
        const path = url.replace('http://news-service:8000', '');
        calls.push([init.method, path, init.body && JSON.parse(init.body)]);
        if (path.startsWith('/podcast/audio')) return { status: 206, headers: { 'Content-Range': 'bytes 0-3/4', 'Content-Type': 'audio/mpeg' }, body: new Uint8Array(4) };
        const [status, body] = all[`${init.method} ${path.split('?')[0]}`] ?? [404, { error: 'not found' }];
        return { status, body: JSON.stringify(body) };
      },
    },
  };
  return { api, calls };
}

let root, holder;
const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });
async function show(api, props = {}) {
  setApi(api);
  holder = document.body.appendChild(document.createElement('div'));
  root = createRoot(holder);
  await act(async () => root.render(h(PodcastsPage, props)));
  await settle();
}
const press = async (text) => { await act(async () => [...holder.querySelectorAll('button')].find((b) => b.textContent === text || b.getAttribute('aria-label') === text).click()); await settle(); };
afterEach(() => { act(() => root?.unmount()); root = null; holder?.remove(); player.resetPlayer(); resetShellHeader(); });

describe('podcasts', () => {
  it('adds its page on Home only, for who has a key', async () => {
    const { api } = fake();
    await activate(api);
    expect(api.ui.setPages.mock.calls[0][0][0]).toMatchObject({ id: 'podcasts', homeOnly: true, keepAlive: true });
    const none = fake({}, false);
    await activate(none.api);
    expect(none.api.ui.setPages).not.toHaveBeenCalled();
  });

  it('keeps each view in the address', () => {
    for (const path of ['', 'started', 'shows', 'show/3', 'directory', 'directory/Tech', 'add', 'playing']) expect(routePath(parseRoute(path))).toBe(path);
    expect(parseRoute('show/abc').view).toBe('latest');
  });

  it('lists the episodes and plays one', async () => {
    const { api, calls } = fake();
    await show(api);
    expect(holder.textContent).toContain('Episode nine');
    await press('ep.play {"title":"Episode nine"}');
    expect(calls.some(([, path]) => path === '/podcast/audio?episode=9')).toBe(true);
    expect(holder.querySelector('[data-testid="player-bar"]')).not.toBeNull();
  });

  it('follows a show from its directory in one press', async () => {
    const { api, calls } = fake();
    await show(api, { path: 'directory' });
    await press('dir.follow');
    expect(calls).toContainEqual(['POST', '/podcasts', { url: 'https://a.test/feed' }]);
    expect(holder.textContent).toContain('dir.followed');
  });

  it('says why an address is refused', async () => {
    const { api, calls } = fake({ 'POST /podcasts': [200, { result: 'nosound' }] });
    await show(api, { path: 'add' });
    const input = holder.querySelector('input[data-kit="Input"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, ' https://a.test/page ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press('add.submit');
    expect(calls).toContainEqual(['POST', '/podcasts', { url: 'https://a.test/page' }]);
    expect(holder.querySelector('[data-testid="notice"]').textContent).toContain('result.nosound');
    expect(input.value.trim()).toBe('https://a.test/page');   // kept, to be corrected
  });
});
