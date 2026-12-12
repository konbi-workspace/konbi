// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import * as music from '../src/lib/player.js';

const songs = [{ path: '/a.mp3', name: 'a.mp3', size: 1 }, { path: '/b.mp3', name: 'b.mp3', size: 1 }];
const client = { read: async () => new Uint8Array(1) };

describe('the player (F41)', () => {
  const told = [];
  afterEach(() => { music.resetPlayer(); told.length = 0; });
  it('plays on out of the page and tells the app bar', async () => {
    URL.createObjectURL = () => 'blob:next'; URL.revokeObjectURL = () => {};
    HTMLMediaElement.prototype.play = () => Promise.resolve(); HTMLMediaElement.prototype.pause = () => {};
    music.setPlayerApi({ ui: { setPlayer: async (v) => { told.push(v); } }, storage: { get: async () => null, set: async () => {} } });
    const place = document.body.appendChild(document.createElement('div'));
    const detach = music.attach(place);
    music.open({ client, path: '/a.mp3', name: 'a.mp3', url: 'blob:a', auto: true });
    music.setSongs(songs);
    detach();
    expect(music.element().parentNode).toBe(document.body);
    expect(told.at(-1)).toMatchObject({ page: 'files', path: 'a.mp3', title: 'a' });
    expect(await music.step(1)).toBe(true);
    expect(told.at(-1).title).toBe('b');
    // The page still shows a.mp3: opening it again doesn't go back to it.
    music.open({ client, path: '/a.mp3', name: 'a.mp3', url: 'blob:a', auto: true });
    expect(music.playerState().path).toBe('/b.mp3');
    music.close();
    expect(told.at(-1)).toBe(null);
  });
  it('pauses when the app bar answers so', async () => {
    let paused = 0;
    HTMLMediaElement.prototype.play = () => Promise.resolve(); HTMLMediaElement.prototype.pause = () => { paused++; };
    music.setPlayerApi({ ui: { setPlayer: async (v) => (v ? 'pause' : undefined) }, storage: { get: async () => null, set: async () => {} } });
    music.open({ client, path: '/a.mp3', name: 'a.mp3', url: 'blob:a', auto: true });
    await new Promise((r) => setTimeout(r, 0));
    expect(paused).toBeGreaterThan(0);
  });
});
