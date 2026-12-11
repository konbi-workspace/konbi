import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearMiniPlayer, miniPlayer, PLAYER_TIMEOUT_MS, setMiniPlayer } from '../plugin-sandbox/mini-player';
import { nextFrames, MAX_KEPT_PAGES, type PageFrame } from '../plugin-sandbox/kept-pages';
import { wavePoints } from '@/components/layout/mini-player';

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
  it('draws a flat line without a wave', () => {
    expect(wavePoints([])).toBe('0.0,9.0 28.0,9.0');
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
