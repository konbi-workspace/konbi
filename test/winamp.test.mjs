// The songs Winamp's list is given (SPEC F30).
import { describe, expect, it } from 'vitest';
import { MOST_SONGS, SONG_LIMIT, following, songMessage } from '../src/lib/playlist.js';

const e = (name, size = 10, isDir = false) => ({ name, path: `/m/${name}`, size, isDir });

describe('the playlist', () => {
  it('takes the songs after the opened one, then those before it', () => {
    const list = [e('sub', 0, true), e('a.mp3'), e('b.mp3'), e('c.flac'), e('notes.txt'), e('film.mp4')];
    expect(following(list, '/m/b.mp3').map((x) => x.name)).toEqual(['c.flac', 'a.mp3']);
  });
  it('stays within its limits', () => {
    const list = [e('0.mp3'), e('big.mp3', SONG_LIMIT + 1), ...Array.from({ length: 30 }, (_, i) => e(`s${i}.mp3`))];
    const out = following(list, '/m/0.mp3');
    expect(out).toHaveLength(MOST_SONGS - 1);
    expect(out.some((x) => x.name === 'big.mp3')).toBe(false);
  });
});

describe('a song for the player page', () => {
  it('is a copy of the bytes, with its type', () => {
    const own = new Uint8Array([1, 2, 3, 4]).subarray(1, 3);
    const m = songMessage('load', own, 'a.flac');
    expect(m).toMatchObject({ konbiwinamp: 1, type: 'load', track: { name: 'a.flac', mime: 'audio/flac' } });
    expect([...new Uint8Array(m.track.bytes)]).toEqual([2, 3]);
    expect(m.track.bytes).not.toBe(own.buffer);
  });
});
