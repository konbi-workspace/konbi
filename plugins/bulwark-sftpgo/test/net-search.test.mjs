// Network folders in the search (SPEC F28): walked by the plugin, within limits.
import { describe, expect, it } from 'vitest';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { fakeDrive } from '../test-utils/fake-drive.mjs';
import { createClient } from '../src/lib/client.js';
import { KEEP_MS, networkIndex } from '../src/lib/net-search.js';

const make = (tree, opts = {}) => {
  const drive = fakeDrive(tree, opts);
  const api = fakeApi({ handlers: drive.handlers() });
  return { api, client: createClient(api, 'https://f.example', { sleep: async () => {} }) };
};
const tree = { '/NAS/a/b/c/deep.txt': 'x', '/NAS/top.txt': 'y', '/Own/mine': 'z', '/Other/o': 'o' };

describe('network folders in the search', () => {
  it('walks them all, and only them, once for a while', async () => {
    const { api, client } = make(tree);
    let now = 1000;
    const index = networkIndex(client, ['/NAS', '/Other'], { now: () => now });
    await index.finished;
    expect(index.entries.map((e) => e.path).sort()).toEqual(['/NAS/a', '/NAS/a/b', '/NAS/a/b/c', '/NAS/a/b/c/deep.txt', '/NAS/top.txt', '/Other/o']);
    expect([index.done, index.more, index.failed]).toEqual([true, false, []]);
    const calls = api.calls('proxy.fetch').length;
    expect(networkIndex(client, ['/Other', '/NAS'], { now: () => now })).toBe(index);
    expect(api.calls('proxy.fetch')).toHaveLength(calls);
    now += KEEP_MS + 1;
    expect(networkIndex(client, ['/NAS', '/Other'], { now: () => now })).not.toBe(index);
  });
  it('stops at its limit and says so', async () => {
    const index = networkIndex(make(tree).client, ['/NAS'], { folders: 2 });
    await index.finished;
    expect(index.more).toBe(true);
    expect(index.entries.some((e) => e.name === 'deep.txt')).toBe(false);
  });
  it('names a server that does not answer, and searches the others', async () => {
    const index = networkIndex(make(tree, { fail: (what, method, path) => (path === '/NAS' ? 500 : 0) }).client, ['/NAS', '/Other']);
    await index.finished;
    expect([index.failed, index.entries.map((e) => e.name)]).toEqual([['NAS'], ['o']]);
  });
});
