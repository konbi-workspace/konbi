import { describe, it, expect, vi } from 'vitest';
import { compressAttachment, fit, kindOf, renamed, seeThrough } from '../src/lib/compress.js';

const MB = 1024 * 1024;
const attachment = { id: 'a1', name: 'photo.png', type: 'image/png', size: 4 * MB };
const host = (bytes = 4000, read) => ({
  composer: { readAttachment: read ?? vi.fn(async () => ({ data: new ArrayBuffer(bytes) })), replaceAttachment: vi.fn(async () => true) },
  jmap: { uploadBlob: vi.fn(async (data) => ({ blobId: 'B2', size: data.byteLength })) },
});
const picture = (size, type = 'image/jpeg') => ({ picture: async () => ({ data: new ArrayBuffer(size), type }) });

describe('compressing an attachment', () => {
  it('knows what it can do', () => {
    expect(kindOf(attachment)).toBe('picture');
    expect(kindOf({ name: 'A.PDF', type: 'application/octet-stream', size: MB })).toBe('pdf');
    expect(kindOf({ name: 'a.heic', type: 'image/heic', size: MB })).toBeNull();
    expect(kindOf({ name: 'a.pdf', type: 'application/pdf', size: 26 * MB })).toBeNull();
  });
  it('sizes and names the copy', () => {
    expect(fit(4000, 3000)).toEqual({ width: 2048, height: 1536 });
    expect(fit(800, 600)).toEqual({ width: 800, height: 600 });
    expect(renamed('photo.png', 'image/jpeg')).toBe('photo.jpg');
    expect(renamed('photo.JPEG', 'image/jpeg')).toBe('photo.JPEG');
    expect(renamed('scan', 'application/pdf')).toBe('scan');
    expect([seeThrough([0, 0, 0, 255]), seeThrough([0, 0, 0, 254])]).toEqual([false, true]);
  });
  it('puts the smaller file in its place', async () => {
    const api = host();
    expect(await compressAttachment(api, null, 'c', attachment, picture(1000))).toEqual({ before: 4000, after: 1000 });
    expect(api.composer.replaceAttachment).toHaveBeenCalledWith('c', 'a1', { blobId: 'B2', name: 'photo.jpg', type: 'image/jpeg', size: 1000 });
  });
  it('leaves it when hardly smaller', async () => {
    const api = host();
    expect(await compressAttachment(api, null, 'c', attachment, picture(3900))).toEqual({ before: 4000 });
    expect(api.jmap.uploadBlob).not.toHaveBeenCalled();
    expect(api.composer.replaceAttachment).not.toHaveBeenCalled();
  });
  it('has the server rewrite a PDF, and gives its reason', async () => {
    const pdf = { id: 'a2', name: 'a.pdf', type: 'application/pdf', size: 2 * MB };
    const service = { shrinkFile: vi.fn(async () => ({ data: new ArrayBuffer(10) })) };
    expect(await compressAttachment(host(), service, 'c', pdf)).toEqual({ before: 4000, after: 10 });
    expect(service.shrinkFile.mock.calls[0][1]).toBe('medium');
    await expect(compressAttachment(host(), { shrinkFile: async () => ({ error: 'damaged' }) }, 'c', pdf)).rejects.toMatchObject({ reason: 'damaged' });
    await expect(compressAttachment(host(), null, 'c', pdf)).rejects.toMatchObject({ reason: 'unavailable' });
  });
  it('reads again when someone was typing', async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('composer_changed')).mockResolvedValue({ data: new ArrayBuffer(4000) });
    expect(await compressAttachment(host(4000, read), null, 'c', attachment, picture(1000))).toMatchObject({ after: 1000 });
    expect(read).toHaveBeenCalledTimes(2);
  });
});
