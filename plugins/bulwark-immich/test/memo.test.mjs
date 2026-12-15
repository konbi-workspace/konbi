import { describe, expect, it } from 'vitest';
import { publishPhotos } from '../src/lib/memo.js';

const immich = { asset: async (id) => ({ originalFileName: `${id}.HEIC` }), thumbnail: async () => new Uint8Array([1, 2, 3]).buffer };
const api = (fail) => {
  const sent = [];
  return { sent, proxy: {
    accounts: async () => [{ credentialId: 'memos', connected: true, origin: 'http://memos:5230' }],
    fetch: async (_k, url, init) => {
      sent.push([init.method, url.replace('http://memos:5230', ''), init.body && JSON.parse(init.body)]);
      return fail && url.endsWith('/attachments') ? { status: 500 } : { status: 200, body: '{"name":"memos/m1"}' };
    },
  } };
};

describe('photos in a memo', () => {
  it('makes a private memo with each preview', async () => {
    const a = api(false);
    expect(await publishPhotos(a, immich, ['x', 'y'])).toBe(2);
    expect(a.sent[0][2]).toMatchObject({ visibility: 'PRIVATE', content: 'x.jpg, y.jpg\n\n#photos' });
    expect(a.sent[1][2]).toMatchObject({ filename: 'x.jpg', content: 'AQID', memo: 'memos/m1' });
  });
  it('leaves no half memo behind', async () => {
    const a = api(true);
    await expect(publishPhotos(a, immich, ['x'])).rejects.toThrow('memos');
    expect(a.sent.at(-1).slice(0, 2)).toEqual(['DELETE', '/api/memos/m1']);
  });
});
