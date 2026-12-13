// @vitest-environment jsdom
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import * as music from '../src/lib/player.js';
import { clock, PlayerBar, SongTicker, useSongHeader } from '../src/ui/song-bar.js';

afterEach(() => { cleanup(); music.resetPlayer(); });

describe('the player bar', () => {
  it('drives the audio element', () => {
    let played = 0, stopped = 0;
    HTMLMediaElement.prototype.play = () => { played++; return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = () => {};
    render(h(PlayerBar, { t: (k) => k, next: () => {}, onStop: () => { stopped++; } }));
    fireEvent.click(screen.getByTestId('drive-play'));
    fireEvent.click(screen.getByTestId('drive-stop'));
    fireEvent.click(screen.getByTestId('drive-sound'));
    expect([played, stopped, music.element().muted]).toEqual([1, 1, true]);
    expect(screen.getByTestId('drive-previous').disabled).toBe(true);
    expect(screen.getByTestId('drive-next').disabled).toBe(false);
    expect(music.element().controls).toBeFalsy();
  });
  it('writes times', () => {
    expect([clock(0), clock(75), clock(3725), clock(NaN)]).toEqual(['0:00', '1:15', '1:02:05', '0:00']);
  });
});

describe('the top bar’s line', () => {
  const scrolls = (room, length) => {
    let runs = 0;
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => room });
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => length });
    HTMLElement.prototype.animate = () => { runs++; return { cancel() {} }; };
    render(h(SongTicker, { path: '/a.mp3', name: 'a.mp3', bytes: null }));
    cleanup();
    return runs > 0;
  };
  it('scrolls only when it does not fit', () => {
    expect([scrolls(300, 100), scrolls(100, 300)]).toEqual([false, true]);
  });
});

describe('a song under the webmail’s header (phone)', () => {
  it('asks for one header, answers its ⋮ and back, and gives it back', async () => {
    const asked = [];
    const api = { ui: { setPhoneHeader: async (v) => { asked.push(v); return !!v; } } };
    let chosen = 0, left = 0, shown = false;
    const items = () => [{ id: 'status', label: 'Set as status', icon: 'mood-smile', onSelect: () => { chosen++; } }];
    const song = { path: '/a.mp3', name: 'a.mp3', bytes: null };
    function View({ press, on }) { shown = useSongHeader({ api, song: on ? song : null, items, press, onBack: () => { left++; } }); return null; }
    const { rerender } = render(h(View, { on: true }));
    await waitFor(() => expect(shown).toBe(true));
    expect(asked[0]).toMatchObject({ title: 'a', lead: 'back', scroll: true, items: [{ id: 'status' }] });
    rerender(h(View, { on: true, press: { n: 1, id: 'status' } }));
    rerender(h(View, { on: true, press: { n: 2, id: 'back' } }));
    expect([chosen, left]).toEqual([1, 1]);
    rerender(h(View, { on: false }));
    expect(asked.at(-1)).toBeNull();
    expect(shown).toBe(false);
  });
});
