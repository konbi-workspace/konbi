import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearMiniPlayer, miniPlayer, pauseMiniPlayer, PLAYER_TIMEOUT_MS, setMiniPlayer } from '../plugin-sandbox/mini-player';
import { nextFrames, MAX_KEPT_PAGES, type PageFrame } from '../plugin-sandbox/kept-pages';
import { barHeights } from '@/components/layout/mini-player';

describe('mini player', () => {
  afterEach(() => { clearMiniPlayer(); vi.useRealTimers(); });
  it('holds what plays until told otherwise or no longer heard from', () => {
    vi.useFakeTimers();
    setMiniPlayer('drive', { page: 'files', path: 'a.mp3', title: 'A', playing: true, wave: [2, -2, 'x'] });
    expect(miniPlayer()).toMatchObject({ pluginId: 'drive', title: 'A', wave: [1, -1, 0] });
    setMiniPlayer('other', null);
    expect(miniPlayer()).not.toBe(null);
    vi.advanceTimersByTime(PLAYER_TIMEOUT_MS);
    expect(miniPlayer()).toBe(null);
    expect(() => setMiniPlayer('drive', { title: 1 })).toThrow();
  });
  it('stays while its page\'s frame does, however long it is silent', () => {
    vi.useFakeTimers();
    let open = true;
    vi.stubGlobal('CSS', { escape: (v: string) => v });
    vi.stubGlobal('document', { querySelector: () => (open ? {} : null) });
    setMiniPlayer('drive', { page: 'files', path: 'a.mp3', title: 'A', playing: false });
    vi.advanceTimersByTime(10 * PLAYER_TIMEOUT_MS);
    expect(miniPlayer()).not.toBe(null);
    open = false;
    vi.advanceTimersByTime(PLAYER_TIMEOUT_MS);
    expect(miniPlayer()).toBe(null);
    vi.unstubAllGlobals();
  });
  it('asks the plugin to pause, once, after a click on the bars', () => {
    const playing = { page: 'files', path: 'a.mp3', title: 'A', playing: true };
    expect(setMiniPlayer('drive', playing)).toBeUndefined();
    pauseMiniPlayer();
    expect(setMiniPlayer('other', playing)).toBeUndefined();
    setMiniPlayer('drive', playing);
    pauseMiniPlayer();
    expect(setMiniPlayer('drive', playing)).toBe('pause');
    expect(setMiniPlayer('drive', playing)).toBeUndefined();
    // Paused already: a click asks nothing of the song played next.
    setMiniPlayer('drive', { ...playing, playing: false });
    pauseMiniPlayer();
    expect(setMiniPlayer('drive', playing)).toBeUndefined();
  });
  it('draws five bars, low without a level', () => {
    expect(barHeights([])).toEqual([3, 3, 3, 3, 3]);
    expect(barHeights([1, 0.5, 0, -1, 2 / 18])).toEqual([18, 9, 3, 18, 3]);
  });
  it('never drops the page that plays from those kept loaded', () => {
    let frames: PageFrame[] = [];
    for (let i = 0; i <= MAX_KEPT_PAGES + 1; i += 1) {
      frames = nextFrames(frames, { key: `k${i}`, pluginId: `p${i}`, pageId: 'x', path: '', fill: true, keep: true }, () => ({ keep: true }), 'p0');
    }
    expect(frames.map((f) => f.pluginId)).toContain('p0');
    expect(frames.map((f) => f.pluginId)).not.toContain('p1');
  });
});
