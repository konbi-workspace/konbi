import { describe, expect, it, vi } from 'vitest';
import { getConnection, hasSite } from '../src/lib/connection.js';

const key = (origin) => ({ credentialId: 'immich', connected: true, origin, username: 'a' });

describe('the Photos server', () => {
  it('has a site only on https', () => {
    expect(hasSite('https://photos.example.test')).toBe(true);
    expect(hasSite('http://immich-server:2283')).toBe(false);
    expect(hasSite(null)).toBe(false);
  });

  it('replaces a key stored for an earlier address', async () => {
    const accounts = vi.fn().mockResolvedValueOnce([key('https://photos.example.test')]).mockResolvedValueOnce([key('http://immich-server:2283')]);
    const disconnect = vi.fn();
    const conn = await getConnection({ proxy: { accounts, disconnect } }, 'http://immich-server:2283');
    expect(disconnect).toHaveBeenCalledWith('immich');
    expect(conn).toEqual({ origin: 'http://immich-server:2283', username: 'a' });
  });

  it('keeps a key for the same address', async () => {
    const disconnect = vi.fn();
    await getConnection({ proxy: { accounts: async () => [key('http://immich-server:2283')], disconnect } }, 'http://immich-server:2283');
    expect(disconnect).not.toHaveBeenCalled();
  });
});
