// @vitest-environment jsdom
// Edge cases meant to break the player and the views. A failing test here is a bug of src/.
import { createElement as h, act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@plugin-host/ui', () => import('./kit.js'));
const { setApi } = await import('../src/lib/host.js');
const { PodcastsPage } = await import('../src/ui/page.js');
const { parseRoute, routePath } = await import('../src/lib/route.js');
const { podcastClient } = await import('../src/lib/client.js');
const player = await import('../src/lib/player.js');
const { resetShellHeader } = await import('../src/lib/shell-header.js');

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let blobs = 0;
URL.createObjectURL = () => `blob:${++blobs}`;
URL.revokeObjectURL = () => {};

// A media element that behaves: paused/ended/currentTime/duration, events queued as a browser does,
// and a new source starts again from 0.
const media = window.HTMLMediaElement.prototype;
const fire = (el, name) => queueMicrotask(() => el.dispatchEvent(new Event(name)));
const def = (name, get, set) => Object.defineProperty(media, name, { configurable: true, get, set });
def('paused', function () { return this._paused ?? true; });
def('ended', function () { return !!this._ended; });
def('duration', function () { return this._duration ?? NaN; });
def('currentTime', function () { return this._time ?? 0; }, function (v) { this._time = v; });
def('src', function () { return this.getAttribute('src') ?? ''; }, function (v) { this.setAttribute('src', v); this._time = 0; this._ended = false; this._duration = NaN; });
media.play = function () { if (this.paused) { this._paused = false; this._ended = false; fire(this, 'play'); } return Promise.resolve(); };
media.pause = function () { if (!this.paused) { this._paused = true; fire(this, 'pause'); } };

const ep = (id, extra = {}) => ({ id, show: 3, showTitle: 'A Show', title: `Ep ${id}`, at: 1790000000, pos: 0, done: false, ...extra });
const defer = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const piece = (size = 4, headers = { 'Content-Range': `bytes 0-${size - 1}/${size}`, 'Content-Type': 'audio/mpeg' }) => ({ status: 206, headers, body: new Uint8Array(size) });

/** `routes`: "GET /podcasts" → [status, body], or a function (path, init) → what proxy.fetch answers. */
function fake(routes = {}, audio = () => piece()) {
  const calls = [];
  const latest = [ep(1, { pos: 120 }), ep(2), ep(3)];
  const all = {
    'GET /podcasts': [200, { shows: [{ id: 3, title: 'A Show', unplayed: 3 }, { id: 4, title: 'Other', unplayed: 0 }], latest }],
    'GET /explore': [200, { categories: [{ name: 'Tech', count: 1 }], items: [{ id: 'x', url: 'https://a.test/feed', name: 'Listed', about: 'about' }], more: [] }],
    'POST /podcasts': [200, { result: 'added' }],
    'POST /podcast/state': [200, { ok: true }],
    ...routes,
  };
  const api = {
    i18n: { t: (k, v) => (v ? `${k} ${JSON.stringify(v)}` : k), locale: 'fr' },
    ui: { setPages: vi.fn(), openPage: vi.fn(), openExternalUrl: vi.fn(), setPlayer: vi.fn() },
    proxy: {
      accounts: async () => [{ credentialId: 'service', connected: true, origin: 'http://news-service:8000/' }],
      fetch: async (_id, url, init) => {
        const path = url.replace('http://news-service:8000', '');
        calls.push([init.method, path, init.body && JSON.parse(init.body)]);
        const bare = path.split('?')[0];
        if (bare === '/podcast/audio') return audio(Number(path.split('=')[1]), init.headers.Range);
        const found = all[`${init.method} ${bare}`] ?? [404, { error: 'not found' }];
        if (typeof found === 'function') return found(path, init);
        return { status: found[0], body: JSON.stringify(found[1]) };
      },
    },
  };
  const saves = () => calls.filter(([, p]) => p === '/podcast/state').map((c) => c[2]);
  const sent = (method, p) => calls.filter(([m, path]) => m === method && path.split('?')[0] === p);
  return { api, calls, saves, sent };
}

let root, holder;
const settle = () => act(async () => { for (let i = 0; i < 60; i += 1) await Promise.resolve(); });
async function show(api, props = {}) {
  setApi(api);
  holder = document.body.appendChild(document.createElement('div'));
  root = createRoot(holder);
  await act(async () => root.render(h(PodcastsPage, props)));
  await settle();
}
const goTo = async (path) => { await act(async () => root.render(h(PodcastsPage, { path }))); await settle(); };
const button = (text) => [...holder.querySelectorAll('button')].find((b) => b.textContent === text || b.getAttribute('aria-label') === text);
const press = async (text) => { await act(async () => button(text).click()); await settle(); };
const playEp = (id) => press(`ep.play {"title":"Ep ${id}"}`);
const audio = () => player.element();
const emit = async (name) => { await act(async () => audio().dispatchEvent(new Event(name))); await settle(); };
const run = async (fn) => { await act(async () => { fn(); }); await settle(); };
const end = () => run(() => { const a = audio(); a._paused = true; a._ended = true; a.dispatchEvent(new Event('pause')); a.dispatchEvent(new Event('ended')); });
const title = () => holder.querySelector('[data-testid="title"]').textContent;
const notice = () => holder.querySelector('[data-testid="notice"]')?.textContent ?? '';

beforeEach(() => { blobs = 0; });
afterEach(async () => {
  act(() => root?.unmount()); root = null; holder?.remove();
  player.resetPlayer(); resetShellHeader(); vi.useRealTimers(); delete window.matchMedia;
});

describe('player: races and failures', () => {
  it('choosing another episode while one loads: only the last one is played', async () => {
    const slow = defer();
    const { api } = fake({}, (id) => (id === 2 ? slow.promise : piece()));
    await show(api);
    await playEp(2);
    await playEp(3);
    const src = audio().src;
    await run(() => slow.resolve(piece()));
    expect(player.playerState().episode.id).toBe(3);
    expect(audio().src).toBe(src);
  });

  it('closing while loading: nothing starts afterwards', async () => {
    const slow = defer();
    const { api } = fake({}, () => slow.promise);
    await show(api);
    await playEp(2);
    await run(player.close);
    await run(() => slow.resolve(piece()));
    expect(audio().paused).toBe(true);
    expect(player.playerState().episode).toBeNull();
  });

  it('BUG play pressed while the next episode loads must not restart the previous sound', async () => {
    const slow = defer();
    const { api } = fake({}, (id) => (id === 2 ? slow.promise : piece()));
    await show(api);
    await playEp(3);
    await playEp(2);
    await run(player.toggle);
    expect(audio().paused).toBe(true);
  });

  it('BUG after a failed episode, play must not replay the previous one and save it under the failed one', async () => {
    const { api, saves } = fake({}, (id) => (id === 2 ? { status: 502, headers: {}, body: new TextEncoder().encode('{"error":"unavailable"}') } : piece()));
    await show(api);
    await playEp(3);
    audio().currentTime = 500;
    await playEp(2);
    expect(player.playerState().failed).toBe(true);
    await run(player.toggle);
    audio().currentTime = 510;
    await run(player.toggle);
    expect(saves().filter((s) => s.episode === 2)).toEqual([]);
  });

  it('retries after a failure and joins many pieces', async () => {
    let fail = true;
    const ranges = [];
    const { api } = fake({}, (_id, range) => {
      if (fail) return { proxyError: 'timeout' };
      const from = Number(/bytes=(\d+)/.exec(range)[1]);
      ranges.push(from);
      return piece(10, { 'content-range': `bytes ${from}-${from + 9}/200`, 'content-type': 'audio/mpeg' });
    });
    await show(api);
    await playEp(2);
    expect(holder.textContent).toContain('player.failed');
    fail = false;
    await playEp(2);
    expect(ranges).toEqual(Array.from({ length: 20 }, (_, i) => i * 10));
    expect(audio().paused).toBe(false);
  });

  it('an empty piece is a failure, not an endless loop', async () => {
    const { api, sent } = fake({}, () => piece(0, { 'Content-Range': 'bytes 0-0/100' }));
    await show(api);
    await playEp(2);
    expect(player.playerState().failed).toBe(true);
    expect(sent('GET', '/podcast/audio')).toHaveLength(1);
  });

  it('BUG a full piece without a total (no Content-Range, or "/*") is not taken for the whole episode', async () => {
    for (const range of [undefined, `bytes 0-${player.PIECE - 1}/*`]) {
      let n = 0;
      const { api } = fake({}, () => piece(n++ ? 4 : player.PIECE, { 'Content-Type': 'audio/mpeg', ...(range && n === 1 ? { 'Content-Range': range } : {}) }));
      await show(api);
      await playEp(2);
      // Either the next piece is asked for, or the episode is refused: never played cut short.
      expect(n > 1 || player.playerState().failed).toBe(true);
      act(() => root.unmount()); root = null; holder.remove(); player.resetPlayer();
    }
  });

  it('BUG a sound the browser cannot decode says it cannot be played', async () => {
    const { api } = fake();
    await show(api);
    await playEp(2);
    await emit('error');
    expect(holder.textContent).toContain('player.failed');
  });
});

describe('player: position', () => {
  it('resumes where it was, and not for a heard episode', async () => {
    const { api } = fake();
    await show(api);
    await playEp(1);
    await emit('loadedmetadata');
    expect(audio().currentTime).toBe(120);
    await run(() => player.play(ep(9, { pos: 50, done: true }), []));
    await emit('loadedmetadata');
    expect(audio().currentTime).toBe(0);
  });

  it('BUG leaving an episode before its metadata came does not wipe its saved position', async () => {
    const { api, saves } = fake();
    await show(api);
    await playEp(1);               // pos 120; metadata not there yet, currentTime is still 0
    await playEp(2);
    expect(saves().filter((x) => x.episode === 1 && x.pos === 0)).toEqual([]);
  });

  it('BUG when the browser refused to start, the resume point does not carry to the next episode', async () => {
    const real = media.play;
    media.play = () => Promise.reject(new Error('NotAllowedError'));
    try {
      const { api } = fake();
      await show(api);
      await playEp(1);             // pos 120; iOS reads nothing before a press on play
      await playEp(2);             // pos 0
      await emit('loadedmetadata');
      expect(audio().currentTime).toBe(0);
    } finally { media.play = real; }
  });

  it('BUG going back to an episode just listened resumes where it was left, not at the old point', async () => {
    const { api } = fake();
    await show(api);
    await playEp(1);
    await emit('loadedmetadata');
    audio().currentTime = 900;
    await playEp(2);
    await playEp(1);
    await emit('loadedmetadata');
    expect(audio().currentTime).toBe(900);
  });

  it('saves every 10 s while playing, on pause, and never while loading', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const slow = defer();
    const { api, saves } = fake({}, (id) => (id === 3 ? slow.promise : piece()));
    await show(api);
    await playEp(2);
    vi.setSystemTime(Date.now() + 11_000);
    audio().currentTime = 11;
    await emit('timeupdate');
    await emit('timeupdate');
    expect(saves()).toEqual([{ episode: 2, pos: 11, done: false }]);
    await playEp(3);
    const n = saves().length;
    vi.setSystemTime(Date.now() + 11_000);
    await emit('timeupdate');
    expect(saves()).toHaveLength(n);
  });

  it('at the end: marks heard and plays the next of the list; after the last, stops', async () => {
    const { api, saves } = fake();
    await show(api);
    await playEp(2);
    await end();
    expect(saves()).toContainEqual({ episode: 2, pos: 0, done: true });
    expect(player.playerState().episode.id).toBe(3);
    await end();
    expect(saves()).toContainEqual({ episode: 3, pos: 0, done: true });
    expect(player.playerState().playing).toBe(false);
  });

  it('an unknown duration does not stop seeking, and seek stays within a known one', async () => {
    const { api } = fake();
    await show(api);
    await playEp(2);
    audio()._duration = Infinity;
    await emit('durationchange');
    await run(() => player.skip(30));
    expect(audio().currentTime).toBe(30);
    await run(() => player.skip(-100));
    expect(audio().currentTime).toBe(0);
    audio()._duration = 60;
    await emit('durationchange');
    await run(() => player.seek(999));
    expect(audio().currentTime).toBe(60);
  });
});

describe('player: speed and sleep timer', () => {
  it('speed stays for the next episode; closing cancels the sleep timer', async () => {
    const { api } = fake();
    await show(api);
    await playEp(2);
    await run(player.nextRate);
    await playEp(3);
    expect(audio().playbackRate).toBe(1.2);
    vi.useFakeTimers();
    player.nextSleep();
    player.close();
    expect(player.playerState().sleep).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the sleep timer pauses the sound', async () => {
    const { api } = fake();
    await show(api);
    await playEp(2);
    vi.useFakeTimers();
    player.nextSleep();
    await act(async () => { await vi.advanceTimersByTimeAsync(15 * 60_000); });
    expect(audio().paused).toBe(true);
    expect(player.playerState().sleep).toBe(0);
  });

  it('BUG the sleep timer ringing while the next episode loads keeps it silent', async () => {
    const slow = defer();
    const { api } = fake({}, (id) => (id === 3 ? slow.promise : piece()));
    await show(api);
    await playEp(2);
    vi.useFakeTimers();
    player.nextSleep();
    await end();                                           // episode 3 starts loading
    await act(async () => { await vi.advanceTimersByTimeAsync(15 * 60_000); });
    await run(() => slow.resolve(piece()));
    expect(audio().paused).toBe(true);
  });
});

describe('views', () => {
  it('odd category names survive the address; malformed paths do not throw', () => {
    for (const arg of ['Société', 'A/B', '100% Tech', 'C# & Co ?', 'a~b']) expect(parseRoute(routePath({ view: 'directory', arg })).arg).toBe(arg);
    expect(parseRoute('directory/Soci%C3%A9t%C3%A9').arg).toBe('Société');
    for (const path of ['directory/%E0%A4%A', '///', 'show/', 'show/-1', null, undefined]) expect(() => parseRoute(path)).not.toThrow();
  });

  it('says it is unreachable on a server error or a proxy error', async () => {
    for (const answer of [() => ({ status: 502, body: '<html>bad gateway</html>' }), () => ({ proxyError: 'refused' }), () => ({ status: 200, body: 'not json' })]) {
      for (const [path, route] of [['', 'GET /podcasts'], ['shows', 'GET /podcasts'], ['directory', 'GET /explore']]) {
        await show(fake({ [route]: answer }).api, { path });
        expect(holder.textContent).toContain('app.unreachable');
        act(() => root.unmount()); root = null; holder.remove();
      }
    }
  });

  it('BUG a show that cannot be read (removed, then Back) does not say "Loading" for ever', async () => {
    const { api } = fake({ 'GET /podcast': [404, { error: 'not found' }] });
    await show(api, { path: 'show/77' });
    expect(holder.textContent).not.toContain('app.loading');
  });

  it('BUG a late answer for the previous show does not replace the one now open', async () => {
    const slow = defer();
    const body = (id) => ({ status: 200, body: JSON.stringify({ id, title: `Show ${id}`, link: '', episodes: [ep(id * 10)] }) });
    const { api } = fake({ 'GET /podcast': (path) => (path.endsWith('=3') ? slow.promise : body(4)) });
    await show(api, { path: 'show/3' });
    await goTo('show/4');
    await run(() => slow.resolve(body(3)));
    expect(title()).toBe('Show 4');
  });

  it('works when the server leaves optional fields out', async () => {
    const { api } = fake({ 'GET /podcasts': [200, { latest: [{ id: 1, title: 'Ep 1' }] }] });
    await show(api);
    expect(holder.textContent).toContain('Ep 1');
    expect(holder.textContent).not.toMatch(/undefined|NaN|Invalid/);
  });

  it('BUG the initials of a show whose name starts with an emoji are not broken characters', async () => {
    const { api } = fake({ 'GET /podcasts': [200, { shows: [{ id: 3, title: '🎙 Radio' }], latest: [] }] });
    await show(api, { path: 'shows' });
    expect(holder.querySelector('[data-testid="show-row"] [aria-hidden]').textContent).toBe('🎙R');
  });

  it('every follow answer has its words', async () => {
    const manifest = (await import('../manifest.json')).default;
    for (const lang of ['fr', 'en']) for (const r of ['added', 'known', 'bad', 'private', 'full', 'unreadable', 'nosound']) expect(manifest.locales[lang][`result.${r}`]).toBeTruthy();
    for (const r of ['added', 'known', 'bad', 'private', 'full', 'unreadable', 'nosound']) {
      await show(fake({ 'POST /podcasts': [200, { result: r }] }).api, { path: 'directory' });
      await press('dir.follow');
      expect(notice()).toContain(`result.${r}`);
      expect(holder.textContent.includes('dir.followed')).toBe(r === 'added' || r === 'known');
      act(() => root.unmount()); root = null; holder.remove();
    }
  });

  it('BUG pressing Follow twice sends one request', async () => {
    const slow = defer();
    const { api, sent } = fake({ 'POST /podcasts': () => slow.promise });
    await show(api, { path: 'directory' });
    await press('dir.follow');
    await press('dir.follow');
    expect(sent('POST', '/podcasts')).toHaveLength(1);
  });

  it('BUG pressing Stop following twice does not end on "That didn\'t work"', async () => {
    const answers = [defer(), defer()];
    let n = 0;
    const { api } = fake({ 'GET /podcast': [200, { id: 3, title: 'A Show', episodes: [] }], 'DELETE /podcasts': () => answers[n++].promise });
    await show(api, { path: 'show/3' });
    await press('show.remove');
    await press('show.remove');
    await run(() => answers[0].resolve({ status: 200, body: '{"ok":true}' }));
    await run(() => answers[1].resolve({ status: 404, body: '{"error":"not found"}' }));   // what the server says the second time
    expect(notice()).not.toContain('app.failed');
  });

  it('unfollowing the show that is playing leaves a player that still works', async () => {
    const { api } = fake({ 'GET /podcast': [200, { id: 3, title: 'A Show', episodes: [ep(2)] }], 'DELETE /podcasts': [200, { ok: true }] });
    await show(api, { path: 'show/3' });
    await playEp(2);
    await press('show.remove');
    expect(audio().paused).toBe(false);
    await run(player.close);
    expect(holder.querySelector('[data-testid="player-bar"]')).toBeNull();
  });

  it('BUG a message does not follow the person to another view', async () => {
    const { api } = fake({ 'POST /podcasts': [200, { result: 'nosound' }] });
    await show(api, { path: 'directory' });
    await press('dir.follow');
    await goTo('started');
    expect(notice()).toBe('');
  });

  it('BUG stopping from "Now playing" does not leave a list titled "Now playing"', async () => {
    const { api } = fake();
    await show(api);
    await playEp(2);
    await goTo('playing');
    await press('player.close');
    expect(title()).not.toBe('view.playing');
  });

  it('on a phone: tabs, a menu that closes on choice, and a way to stop from "Now playing"', async () => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    const { api } = fake();
    await show(api);
    expect(holder.querySelector('nav')).toBeNull();
    await press('nav.menu');
    await press('view.add');
    expect(holder.querySelector('nav')).toBeNull();
    expect(title()).toBe('view.add');
    await press('view.latest');
    await playEp(2);
    await goTo('playing');
    expect(button('player.close')).toBeTruthy();
    expect(button('player.sleep')).toBeTruthy();
  });
});

describe('player: the small equalizer of the app bar', () => {
  it('follows the sound while it plays, and a press on it pauses', async () => {
    window.AudioContext = class {
      state = 'running'; destination = {};
      resume() { return Promise.resolve(); }
      close() {}
      createMediaElementSource() { return { connect() {} }; }
      createAnalyser() { return { frequencyBinCount: 64, connect() {}, getByteFrequencyData: (bins) => bins.fill(255) }; }
    };
    vi.useFakeTimers();
    try {
      const { api } = fake();
      await show(api);
      await playEp(2);
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });
      expect(api.ui.setPlayer.mock.calls.at(-1)[0].wave).toEqual([1, 1, 1, 1, 1]);
      api.ui.setPlayer.mockResolvedValueOnce('pause');
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      expect(audio().paused).toBe(true);
    } finally { delete window.AudioContext; }
  });
});

describe('directory pictures', () => {
  it('asks the picture of a listed show that has one, from the server', async () => {
    const { api, sent } = fake({ 'GET /explore': [200, { categories: [{ name: 'Tech', count: 2 }], items: [{ id: 'abc', url: 'u1', name: 'With', pic: true }, { id: 'def', url: 'u2', name: 'Without' }], more: [] }] });
    await show(api, { path: 'directory' });
    expect(sent('GET', '/explore/cover')).toHaveLength(1);
  });
});

describe('player: listening before the whole episode has come', () => {
  const two = (rest) => { let n = 0; return () => (n++ ? rest.promise : piece(10, { 'content-range': 'bytes 0-9/20' })); };
  const last = () => piece(10, { 'content-range': 'bytes 10-19/20' });

  it('starts with the first piece, then goes on where it stood with the whole', async () => {
    const rest = defer();
    const { api } = fake({}, two(rest));
    await show(api);
    await playEp(2);
    expect(audio().paused).toBe(false);
    const start = audio().src;
    audio().currentTime = 40;
    await run(() => rest.resolve(last()));
    await emit('loadedmetadata');
    expect(audio().src).not.toBe(start);
    expect(audio().currentTime).toBe(40);
    expect(audio().paused).toBe(false);
  });

  it('the end of the first piece is not the end of the episode', async () => {
    const rest = defer();
    const { api, saves } = fake({}, two(rest));
    await show(api);
    await playEp(2);
    await end();
    expect(saves().filter((s) => s.done)).toEqual([]);
    expect(player.playerState().episode.id).toBe(2);
    await run(() => rest.resolve(last()));
    expect(audio().paused).toBe(false);
  });
});

describe('menu', () => {
  it('folds "My shows" and keeps it folded on the account', async () => {
    const { api } = fake();
    const kept = {};
    api.storage = { get: async (k) => kept[k], set: vi.fn(async (k, v) => { kept[k] = v; }) };
    await show(api);
    const rows = () => [...holder.querySelectorAll('nav button')].filter((b) => b.textContent.startsWith('Other'));
    expect(rows()).toHaveLength(1);
    await press('menu.shows');
    expect(rows()).toHaveLength(0);
    expect(api.storage.set).toHaveBeenCalledWith('showsFolded', true, { sync: true });
    await press('menu.shows');
    expect(rows()).toHaveLength(1);
  });
});

describe('heard and under way', () => {
  it('marks an episode by hand, stopping it first', async () => {
    const { api, saves } = fake();
    await show(api);
    await playEp(2);
    await press('ep.mark {"title":"Ep 2"}');
    expect(saves().at(-1)).toEqual({ episode: 2, pos: 0, done: true });
    expect(player.playerState().episode).toBeNull();
  });

  it('lists under "Started" what the server says, however old', async () => {
    const { api } = fake({ 'GET /podcasts': [200, { shows: [], latest: [], started: [ep(77, { pos: 300 })] }] });
    await show(api, { path: 'started' });
    expect(holder.textContent).toContain('Ep 77');
  });

  it('counts an episode left in its last seconds as heard, and keeps the place when the page goes', async () => {
    const { api, saves } = fake();
    await show(api);
    await playEp(2);
    audio()._duration = 600;
    await emit('durationchange');
    audio().currentTime = 100;
    await run(() => window.dispatchEvent(new Event('pagehide')));
    expect(saves().at(-1)).toEqual({ episode: 2, pos: 100, done: false });
    audio().currentTime = 590;
    await run(player.toggle);
    expect(saves().at(-1)).toEqual({ episode: 2, pos: 0, done: true });
  });
});
