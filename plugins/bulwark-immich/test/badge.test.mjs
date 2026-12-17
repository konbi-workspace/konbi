import { describe, expect, it, vi } from 'vitest';
import { SEEN, countNew, markSeen, refreshBadge } from '../src/lib/badge.js';

const found = (...ids) => ({ assets: { items: ids.map((id) => ({ id })) } });

function host(stored = {}) {
  return {
    storage: { get: async (k) => stored[k], set: vi.fn(async (k, v) => { stored[k] = v; }) },
    ui: { setPageBadge: vi.fn() },
    stored,
  };
}
const immich = (mine, albums = {}) => ({
  albums: async () => Object.keys(albums).map((id) => ({ id })),
  metadataSearch: vi.fn(async ({ albumIds }) => found(...(albumIds ? albums[albumIds[0]] : mine))),
});

describe('badge', () => {
  it('counts my uploads and those of shared albums once each', async () => {
    const server = immich(['a', 'b'], { one: ['b', 'c'], two: ['d'] });
    expect(await countNew(server, '2026-01-01T00:00:00.000Z')).toBe(4);
    expect(server.metadataSearch).toHaveBeenCalledWith({ albumIds: ['one'], createdAfter: '2026-01-01T00:00:00.000Z', size: 100 });
  });

  it('shows nothing the first time and remembers when', async () => {
    const api = host();
    await refreshBadge(api, immich(['a']));
    expect(api.stored[SEEN]).toBeTruthy();
    expect(api.ui.setPageBadge).toHaveBeenCalledWith('photos', null);
  });

  it('shows the count, and clears it when Photos is opened', async () => {
    const api = host({ [SEEN]: '2026-01-01T00:00:00.000Z' });
    await refreshBadge(api, immich(['a', 'b']));
    expect(api.ui.setPageBadge).toHaveBeenLastCalledWith('photos', 2);
    await markSeen(api);
    expect(api.ui.setPageBadge).toHaveBeenLastCalledWith('photos', null);
    expect(api.storage.set).toHaveBeenLastCalledWith(SEEN, expect.any(String), { sync: true });
  });

  it('drops a count made before Photos was opened', async () => {
    const api = host({ [SEEN]: '2026-01-01T00:00:00.000Z' });
    const server = immich(['a']);
    server.albums = async () => { api.stored[SEEN] = '2026-02-01T00:00:00.000Z'; return []; };
    await refreshBadge(api, server);
    expect(api.ui.setPageBadge).not.toHaveBeenCalled();
  });
});
