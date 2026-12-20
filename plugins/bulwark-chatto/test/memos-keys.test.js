import { describe, expect, it } from 'vitest';
import { hashKey, tagColors } from '../src/lib/tag-colors.js';

describe('the colour of a memo\'s tag', () => {
  it('is that of the konbi tag of the same name', async () => {
    const api = { proxy: { accounts: async () => [{ credentialId: 'tags', connected: true, origin: 'http://x/' }],
      fetch: async () => ({ status: 200, body: JSON.stringify({ tags: [{ name: 'Projet Est', color: '#123456' }] }) }) } };
    expect((await tagColors(api))[hashKey('projet-est')]).toBe('#123456');
    expect(await tagColors({ proxy: { accounts: async () => [] } })).toEqual({});
  });
});
