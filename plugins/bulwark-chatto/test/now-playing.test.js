import { describe, expect, it } from 'vitest';
import { createNowPlaying } from '../src/lib/now-playing.js';

const make = (first = null) => {
  const chat = { status: first };
  const song = createNowPlaying({ read: async () => chat.status, set: async (s) => { chat.status = s; }, clear: async () => { chat.status = null; } });
  return { chat, song };
};

describe('the song as a status', () => {
  it('is set while it plays, and the status of before comes back', async () => {
    const { chat, song } = make({ emoji: '☕', text: 'Break', expiresAt: null });
    await song('One');
    await song('Two');
    expect(chat.status).toMatchObject({ emoji: '🎵', text: 'Two' });
    await song(null);
    expect(chat.status).toEqual({ emoji: '☕', text: 'Break', expiresAt: null });
  });
  it('is taken away when there was none, and leaves one chosen by hand', async () => {
    const { chat, song } = make();
    await song('One');
    await song(null);
    expect(chat.status).toBe(null);
    await song('Two');
    chat.status = { emoji: '📞', text: 'On a call' };
    await song('Three');
    await song(null);
    expect(chat.status).toEqual({ emoji: '📞', text: 'On a call' });
  });
});
