// The saving of an edited copy (SPEC F17). The editor's own tests are in shared/photo-editor.
import { describe, expect, it, vi } from 'vitest';
import { saveEdited } from '../src/lib/edited.js';

describe('saving a copy', () => {
  const details = { originalFileName: 'trip.jpg', fileCreatedAt: '2025-06-01T10:00:00.000Z', exifInfo: { description: 'Lake' } };
  const out = { bytes: new Uint8Array([1, 2, 3]), type: 'image/jpeg' };
  const fake = (more = {}) => ({ uploadCheck: vi.fn(async () => ({ results: [] })), upload: vi.fn(async () => ({ id: 'new', status: 'created' })), updateOne: vi.fn(async () => {}), addToAlbum: vi.fn(async () => {}), ...more });
  it('is a new photo with the original\'s date and description, in the open album', async () => {
    const immich = fake();
    expect(await saveEdited(immich, details, out, { albumId: 'al' })).toEqual({ id: 'new', name: 'trip (edited).jpg', inAlbum: true });
    const body = new TextDecoder().decode(immich.upload.mock.calls[0][0]);
    expect(body).toContain('filename="trip (edited).jpg"');
    expect(body).toContain('2025-06-01T10:00:00.000Z');
    expect(immich.updateOne).toHaveBeenCalledWith('new', { description: 'Lake' });
    expect(immich.addToAlbum).toHaveBeenCalledWith('al', ['new']);
  });
  it('says when the album refuses it, and fails when the upload does', async () => {
    const no = async () => { throw new Error('nope'); };
    expect((await saveEdited(fake({ addToAlbum: no }), details, out, { albumId: 'al' })).inAlbum).toBe(false);
    await expect(saveEdited(fake({ upload: no }), details, out)).rejects.toThrow('nope');
  });
});
