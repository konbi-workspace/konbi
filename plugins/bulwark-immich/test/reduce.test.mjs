import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { freeName, reducePhotos } from '../src/lib/reduce.js';

const assets = {
  a: { originalFileName: 'mer.jpg', type: 'IMAGE', exifInfo: { fileSizeInByte: 1000 } },
  b: { originalFileName: 'mer.jpg', type: 'IMAGE', exifInfo: { fileSizeInByte: 1000 } },
  heic: { originalFileName: 'chat.HEIC', type: 'IMAGE', exifInfo: { fileSizeInByte: 1000 } },
  big: { originalFileName: 'pano.jpg', type: 'IMAGE', exifInfo: { fileSizeInByte: 30 * 1024 * 1024 } },
  small: { originalFileName: 'icone.png', type: 'IMAGE', originalMimeType: 'image/png', exifInfo: { fileSizeInByte: 5 } },
  film: { originalFileName: 'film.mp4', type: 'VIDEO' },
};
const calls = [];
const immich = {
  asset: async (id) => { if (!assets[id]) throw new Error('gone'); return assets[id]; },
  original: async (id) => { calls.push(`original ${id}`); return new Uint8Array(id === 'small' ? 5 : 1000); },
  thumbnail: async (id, size) => { calls.push(`${size} ${id}`); return new Uint8Array(500); },
};
const process = async () => ({ bytes: new Uint8Array(100), type: 'image/jpeg' });
const options = { quality: '75', max: '2560' };

describe('lighter copies', () => {
  it('one picture is one file', async () => {
    const res = await reducePhotos(immich, ['a'], options, { process });
    expect(res.file).toMatchObject({ filename: 'mer (compressed).jpg', contentType: 'image/jpeg' });
    expect(res.file.content.byteLength).toBe(100);
  });
  it('several are a zip; videos left out, failures counted', async () => {
    calls.length = 0;
    const res = await reducePhotos(immich, ['a', 'b', 'heic', 'big', 'small', 'film', 'no'], options, { process, zipName: 'Été.zip' });
    expect(res).toMatchObject({ made: 5, preview: 2, kept: 1, skipped: 1, failed: 1 });
    expect(res.file).toMatchObject({ filename: 'Été.zip', contentType: 'application/zip' });
    const zip = await JSZip.loadAsync(res.file.content, { checkCRC32: true });
    expect(Object.keys(zip.files).sort()).toEqual(['chat (compressed).jpg', 'icone.png', 'mer (compressed) 2.jpg', 'mer (compressed).jpg', 'pano (compressed).jpg']);
    // HEIC and originals too big for the proxy come from the preview.
    expect(calls).toContain('preview heic');
    expect(calls).toContain('preview big');
    expect(calls).not.toContain('original big');
  });
  it('nothing to make gives no file', async () => {
    expect((await reducePhotos(immich, ['film'], options, { process })).file).toBeNull();
  });
  it('keeps names apart', () => {
    const taken = new Set();
    expect([freeName('A.jpg', taken), freeName('a.jpg', taken)]).toEqual(['A.jpg', 'a 2.jpg']);
  });
});
