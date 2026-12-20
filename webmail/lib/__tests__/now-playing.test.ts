import { describe, expect, it, vi } from 'vitest';
import { addNowPlayingListener, announceNowPlaying } from '../plugin-sandbox/now-playing';

describe('now playing', () => {
  it('tells the other plugins that listen, and says whether any does', () => {
    expect(announceNowPlaying('drive', undefined)).toBe(false);
    const chat = vi.fn(async () => {});
    const own = vi.fn(async () => {});
    const a = addNowPlayingListener('chat', chat);
    const b = addNowPlayingListener('drive', own);
    expect(announceNowPlaying('drive', undefined)).toBe(true);
    expect(chat).not.toHaveBeenCalled();
    announceNowPlaying('drive', '  A \n song ');
    announceNowPlaying('drive', null);
    expect(chat.mock.calls).toEqual([['A song'], [null]]);
    expect(own).not.toHaveBeenCalled();
    a.dispose(); b.dispose();
    expect(announceNowPlaying('drive', 'x')).toBe(false);
  });
});
