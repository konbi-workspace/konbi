import { describe, expect, it } from 'vitest';
import { songLine } from '../src/ui/song-bar.js';
import { peekTags, writeTags } from '../src/lib/id3.js';
import { byTrack, headTags, songInfo } from '../src/lib/song-info.js';
import { songTitle } from '../src/lib/player.js';

const file = writeTags(new Uint8Array(4000), { title: 'Ménilmontant', artist: 'Trenet', album: 'Chansons', cover: { bytes: new Uint8Array(2000).fill(7), type: 'image/png' } });

describe('what the player says about a song', () => {
  it('is what the tags say, else the file’s name', () => {
    expect(songInfo('01 piste.mp3', file)).toMatchObject({ title: 'Ménilmontant', artist: 'Trenet', album: 'Chansons' });
    expect(songInfo('01 piste.mp3', new Uint8Array(10))).toMatchObject({ title: '01 piste', artist: '' });
    expect(songTitle('01 piste.mp3', file)).toBe('Ménilmontant — Trenet');
  });
  it('is read without the whole file, past a big cover written first', async () => {
    const big = writeTags(new Uint8Array(4000), { title: 'Ménilmontant', artist: 'Trenet', cover: { bytes: new Uint8Array(200000).fill(7), type: 'image/png' } });
    const asked = [];
    const client = { head: async (_song, length, { from = 0 } = {}) => { asked.push(from); return big.subarray(from, from + length); } };
    expect(await headTags(client, {})).toMatchObject({ title: 'Ménilmontant', artist: 'Trenet' });
    expect(asked).toHaveLength(2);
    expect(peekTags(new Uint8Array(20))).toEqual({});
  });
});

describe('the list’s order', () => {
  it('is by album then track number, the others after', () => {
    const tags = { c: { track: '1/12', album: 'B' }, a: { track: '10', album: 'A' }, b: { track: '2', album: 'A' } };
    expect(byTrack(['x', 'c', 'a', 'b', 'y'], (s) => tags[s])).toEqual(['b', 'a', 'c', 'x', 'y']);
  });
});

describe('the top bar’s line', () => {
  it('has the title, artist, album and year', () => {
    const tagged = writeTags(new Uint8Array(100), { title: 'T', artist: 'A', album: 'B', year: '1938' });
    expect(songLine('x.mp3', tagged)).toBe('T · A · B · 1938');
    expect(songLine('x.mp3', new Uint8Array(10))).toBe('x');
  });
});
