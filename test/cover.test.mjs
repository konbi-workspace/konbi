import { describe, expect, it } from 'vitest';
import { coverBlob, coverOf, headLength } from '../src/lib/cover.js';

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5];
const text = (s) => [...s].map((c) => c.charCodeAt(0));
const ss = (n) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
const be32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

const apic = [0, ...text('image/jpeg'), 0, 3, ...text('front'), 0, ...JPEG];
const id3 = (frames, version = 4) => Uint8Array.from([...text('ID3'), version, 0, 0, ...ss(frames.length), ...frames]);
const frame = (name, body, version = 4) => [...text(name), ...(version === 4 ? ss(body.length) : be32(body.length)), 0, 0, ...body];

describe('a song\'s cover', () => {
  it('reads the picture of an ID3v2.4 and v2.3 tag, after other frames', () => {
    for (const v of [3, 4]) {
      const tag = id3([...frame('TIT2', [3, ...text('Song')], v), ...frame('APIC', apic, v)], v);
      const got = coverOf(tag);
      expect(got.type).toBe('image/jpeg');
      expect([...got.bytes]).toEqual(JPEG);
    }
  });
  it('reads an ID3v2.2 picture', () => {
    const pic = [0, ...text('JPG'), 3, 0, ...JPEG];
    const tag = id3([...text('PIC'), 0, 0, pic.length, ...pic], 2);
    expect(coverOf(tag).type).toBe('image/jpeg');
  });
  it('reads the picture block of a FLAC', () => {
    const mime = text('image/jpeg');
    const body = [...be32(3), ...be32(mime.length), ...mime, ...be32(0), ...be32(1), ...be32(1), ...be32(24), ...be32(0), ...be32(JPEG.length), ...JPEG];
    const flac = Uint8Array.from([...text('fLaC'), 0x86, 0, 0, body.length, ...body]);
    expect([...coverOf(flac).bytes]).toEqual(JPEG);
  });
  it('has none without a picture, for another format or a broken tag', () => {
    expect(coverOf(id3(frame('TIT2', [3, ...text('Song')])))).toBe(null);
    expect(coverOf(Uint8Array.from(text('RIFF....WAVEfmt ')))).toBe(null);
    expect(coverOf(Uint8Array.from([...text('ID3'), 4, 0, 0, ...ss(40), 0xff, 0xff]))).toBe(null);
  });
  it('makes a picture of the bytes held, or nothing', () => {
    const tag = id3(frame('APIC', apic));
    expect(coverBlob(tag).type).toBe('image/jpeg');
    expect(coverBlob(tag.buffer).size).toBe(JPEG.length);
    expect(coverBlob(Uint8Array.from(text('RIFF....WAVE')))).toBe(null);
  });
  it('says how much to read', () => {
    expect(headLength(Uint8Array.from([...text('ID3'), 4, 0, 0, ...ss(1000)]))).toBe(1010);
    expect(headLength(Uint8Array.from(text('fLaC')))).toBeGreaterThan(1000);
    expect(headLength(Uint8Array.from(text('RIFF....WA')))).toBe(0);
  });
});
