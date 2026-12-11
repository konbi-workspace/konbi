import { describe, expect, it } from 'vitest';
import { readTags, writeTags } from '../src/lib/id3.js';

const t = (s) => [...s].map((c) => c.charCodeAt(0));
const be = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ss = (n) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
const frame = (version, id, data) => (version === 2 ? [...t(id), ...be(data.length).slice(1), ...data] : [...t(id), ...(version === 4 ? ss : be)(data.length), 0, 0, ...data]);
const tag = (version, frames, flags = 0) => { const body = frames.flat(); return [...t('ID3'), version, 0, flags, ...ss(body.length), ...body]; };
const SOUND = [0xff, 0xfb, 0x90, 0, 1, 2, 3, 0xff, 0, 4];
const file = (...parts) => Uint8Array.from(parts.flat());
const text = (s) => [0, ...t(s)];
const apic = (kind, n) => [0, ...t('image/jpeg'), 0, kind, 0, 0xff, 0xd8, 0xff, 0xe0, n];
const endsWith = (bytes, tail) => expect([...bytes.slice(-tail.length)]).toEqual(tail);
const has = (bytes, part) => [...bytes].join(',').includes(part.join(','));

describe('ID3 tags (F38)', () => {
  for (const [version, title, artist, other] of [[2, 'TT2', 'TP1', 'COM'], [3, 'TIT2', 'TPE1', 'COMM'], [4, 'TIT2', 'TPE1', 'COMM']]) {
    it(`changes what was asked in a 2.${version} tag and keeps the rest`, () => {
      const comment = frame(version, other, [0, ...t('eng'), 0, ...t('keep me')]);
      const song = file(tag(version, [frame(version, title, text('Old')), comment]), SOUND);
      const made = writeTags(song, { title: 'Été 日本', artist: 'Someone' });
      expect(made[3]).toBe(version);
      expect(readTags(made)).toMatchObject({ title: 'Été 日本', artist: 'Someone' });
      expect(has(made, comment)).toBe(true);
      endsWith(made, SOUND);
      expect(readTags(writeTags(made, { title: '' }))).toMatchObject({ title: '', artist: 'Someone' });
      expect(artist).toBeTruthy();
    });
  }
  it('gives a file without a tag one, and reads every field back', () => {
    const fields = { title: 'a', artist: 'b', album: 'c', albumArtist: 'd', year: '1999', track: '3/12', genre: 'Jazz' };
    const made = writeTags(file(SOUND), fields);
    expect(readTags(made)).toEqual({ ...fields, cover: null });
    endsWith(made, SOUND);
  });
  it('replaces the front cover, keeps the back one, and removes all', () => {
    const song = file(tag(3, [frame(3, 'APIC', apic(3, 1)), frame(3, 'APIC', apic(4, 2))]), SOUND);
    const made = writeTags(song, { cover: { bytes: Uint8Array.from([0xff, 0xd8, 0xff, 9]), type: 'image/jpeg' } });
    expect([...readTags(made).cover.bytes]).toEqual([0xff, 0xd8, 0xff, 9]);
    expect(has(made, apic(4, 2))).toBe(true);
    expect(has(made, apic(3, 1))).toBe(false);
    expect(readTags(writeTags(made, { cover: null })).cover).toBe(null);
  });
  it('keeps one year when both kinds are there', () => {
    const made = writeTags(file(tag(3, [frame(3, 'TDRC', text('1980')), frame(3, 'TYER', text('1981'))]), SOUND), { year: '2000' });
    expect(readTags(made).year).toBe('2000');
    expect(has(made, t('TDRC'))).toBe(false);
  });
  it('reads an unsynchronised tag and writes it back plain', () => {
    const picture = [0, ...t('image/jpeg'), 0, 3, 0, 0xff, 0xd8, 0xff, 0xe0, 7];
    const body = frame(3, 'APIC', picture).flatMap((b) => (b === 0xff ? [0xff, 0] : [b]));
    const made = writeTags(file([...t('ID3'), 3, 0, 0x80, ...ss(body.length), ...body], SOUND), { title: 'x' });
    expect([...readTags(made).cover.bytes]).toEqual([0xff, 0xd8, 0xff, 0xe0, 7]);
    expect(made[5]).toBe(0);
  });
  it('updates the old tag at the end too', () => {
    const v1 = new Array(128).fill(0);
    v1.splice(0, 6, ...t('TAGOld'));
    const made = writeTags(file(SOUND, v1), { title: 'New', genre: 'Rock' });
    expect(String.fromCharCode(...made.slice(-125, -122))).toBe('New');
    expect(made[made.length - 1]).toBe(255);
    expect(has(made, t('Old'))).toBe(false);
  });
  it('refuses a damaged tag rather than lose a part of it', () => {
    const song = file(tag(4, [[...t('TIT2'), 0, 0, 5, 0, 0, 0, ...text('abc')]]), SOUND);
    expect(() => readTags(song)).toThrow();
    expect(() => writeTags(song, { title: 'x' })).toThrow();
  });
});
