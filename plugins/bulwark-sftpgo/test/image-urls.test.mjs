import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { forgetImageUrls, imageKey, imageUrl, peekImageUrl, warmImage } from '../src/lib/image-urls.js';

let made, revoked;
beforeEach(() => {
  made = 0; revoked = [];
  URL.createObjectURL = () => `blob:${++made}`;
  URL.revokeObjectURL = (u) => revoked.push(u);
});
afterEach(() => forgetImageUrls());

describe('picture addresses (F37)', () => {
  it('makes an address once per picture, and gives the same again', () => {
    const k = imageKey({ path: '/a.png', size: 3, modified: 'x' });
    expect(peekImageUrl(k)).toBe(null);
    const url = imageUrl(k, new Uint8Array([1, 2, 3]), 'image/png');
    expect(imageUrl(k, new Uint8Array([1, 2, 3]), 'image/png')).toBe(url);
    expect(peekImageUrl(k)).toBe(url);
    expect(made).toBe(1);
  });
  it('is another picture when the file changed', () => {
    expect(imageKey({ path: '/a.png', size: 3, modified: 'x' })).not.toBe(imageKey({ path: '/a.png', size: 3, modified: 'y' }));
  });
  it('keeps a few and revokes the oldest', () => {
    const keys = Array.from({ length: 10 }, (_, i) => imageKey({ path: `/${i}.png`, size: 1 }));
    keys.forEach((k) => imageUrl(k, new Uint8Array(1), 'image/png'));
    expect(revoked).toEqual(['blob:1', 'blob:2']);
    expect(peekImageUrl(keys[0])).toBe(null);
    expect(peekImageUrl(keys[9])).toBe('blob:10');
  });
  it('is warmed without failing where nothing decodes', () => {
    const url = warmImage({ path: '/w.png', name: 'w.png', size: 1 }, new Uint8Array(1));
    expect(peekImageUrl(imageKey({ path: '/w.png', size: 1 }))).toBe(url);
  });
});
