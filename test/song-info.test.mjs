import { describe, expect, it } from 'vitest';
import { peekTags, writeTags } from '../src/lib/id3.js';
import { headTags, songInfo } from '../src/lib/song-info.js';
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
