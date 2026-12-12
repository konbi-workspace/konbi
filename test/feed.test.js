// @vitest-environment jsdom
import { createElement as h, act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@plugin-host/ui', () => import('./kit.js'));

const music = await import('../src/lib/player.js');
const { Explore } = await import('../src/ui/explore.js');
const { Podcasts } = await import('../src/ui/podcasts.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const api = (calls = []) => ({ i18n: { t: (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k), locale: 'fr' }, ui: { setPlayer: (v) => { calls.push(v); return Promise.resolve(); }, openExternalUrl() {} } });
let root, box;
const mount = async (node) => { box = document.createElement('div'); document.body.appendChild(box); root = createRoot(box); await act(async () => { root.render(node); }); };
afterEach(async () => { await act(async () => root?.unmount()); box?.remove(); music.resetPlayer(); });

describe('the player', () => {
  it('fetches an episode in pieces, plays it, and tells the app bar', async () => {
    URL.createObjectURL = () => 'blob:ep'; URL.revokeObjectURL = () => {};
    const played = [];
    HTMLMediaElement.prototype.play = function play() { played.push(this.src); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = () => {};
    const asked = [];
    const client = {
      audio: async (id, from, to) => { asked.push([id, from, to]); return { bytes: new Uint8Array(from === 0 ? music.PIECE : 10), total: music.PIECE + 10, type: 'audio/mpeg' }; },
      heard: vi.fn(async () => ({ ok: true })),
    };
    const told = [];
    music.setApi(api(told), client);
    await music.play({ id: 7, title: 'Deux', showTitle: 'Ma radio', pos: 0, done: false }, []);
    await vi.waitFor(() => expect(played).toEqual(['blob:ep']));
    expect(asked).toEqual([[7, 0, music.PIECE - 1], [7, music.PIECE, 2 * music.PIECE - 1]]);
    expect(told.at(-1)).toMatchObject({ page: 'news', path: 'podcasts', title: 'Deux — Ma radio', playing: false });
    music.element().dispatchEvent(new Event('ended'));
    expect(client.heard).toHaveBeenCalledWith(7, 0, true);
    music.close();
    expect(told.at(-1)).toBe(null);
  });
});

describe('Explore', () => {
  it('lists what the directory gives and follows a site', async () => {
    const item = { id: 'a', url: 'https://a.test', name: 'A site', cat: 'Actualités', sub: 'Presse', kind: 'site', lang: 'fr', readable: true, followed: false };
    const client = {
      explore: vi.fn(async () => ({ categories: [{ name: 'Actualités', count: 1, subs: [{ name: 'Presse', count: 1 }] }], items: [item], languages: ['fr'], checking: 0 })),
      follow: vi.fn(async () => { item.followed = true; return { result: 'added' }; }),
    };
    const notes = [];
    await mount(h(Explore, { api: api(), client, tags: [], notify: (n) => notes.push(n) }));
    await vi.waitFor(() => expect(box.querySelector('[data-testid=category]')).not.toBeNull());
    expect(client.explore.mock.calls[0][0]).toMatchObject({ kind: 'site', readable: null });
    // The front page: each category with its sub-categories as links and counts, no site yet.
    expect(box.textContent).toContain('Actualités');
    expect(box.textContent).toContain('Presse');
    expect(box.querySelector('[data-testid=explored]')).toBeNull();
    // A click on a category opens its page: the sites, with a trail back to the directory.
    await act(async () => { box.querySelector('[data-testid=category] button').click(); });
    await vi.waitFor(() => expect(client.explore.mock.calls.at(-1)[0]).toMatchObject({ cat: 'Actualités' }));
    await vi.waitFor(() => expect(box.textContent).toContain('A site'));
    expect(box.querySelector('nav').textContent).toContain('explore.directory');
    const follow = [...box.querySelectorAll('button')].find((b) => b.textContent === 'explore.follow');
    await act(async () => { follow.click(); });
    expect(client.follow).toHaveBeenCalledWith('https://a.test', 'site', 'Actualités');
    expect(notes.at(-1)).toMatchObject({ failed: false });
    expect(box.textContent).toContain('explore.followed');
  });
});

describe('Podcasts', () => {
  it('lists the shows and the episodes to hear', async () => {
    const client = {
      podcasts: async () => ({ shows: [{ id: 1, title: 'Ma radio', unplayed: 2 }], latest: [{ id: 7, title: 'Deux', at: 1790000000, duration: 3600, pos: 0, done: false, show: 1, showTitle: 'Ma radio', summary: 's' }] }),
      podcast: async () => ({ id: 1, title: 'Ma radio', episodes: [] }),
      picture: async () => null,
    };
    await mount(h(Podcasts, { api: api(), client, notify() {}, onExplore() {} }));
    await vi.waitFor(() => expect(box.textContent).toContain('Deux'));
    expect(box.textContent).toContain('Ma radio');
    expect(box.textContent).toContain('pod.unplayed {"count":2}');
  });
});
