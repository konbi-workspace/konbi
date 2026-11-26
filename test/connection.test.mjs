import { describe, expect, it } from 'vitest';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { adminServer, connect, getConnection } from '../src/lib/connection.js';

const listing = async () => ({ status: 200, ok: true, headers: {}, body: [{ name: 'a', mode: 420, size: 1 }] });

describe('connection', () => {
  it('reads the admin server from the config', async () => {
    expect(await adminServer(fakeApi({ handlers: { 'config.get': async () => ({ serverUrl: 'files.example.com/' }) } }))).toBe('https://files.example.com');
    expect(await adminServer(fakeApi({ handlers: { 'config.get': async () => { throw new Error('no'); } } }))).toBe(null);
  });

  it('connects in password mode with the fixed server, then checks the key', async () => {
    const api = fakeApi({ handlers: {
      'proxy.connect': async () => ({ connected: true, origin: 'https://files.example.com' }),
      'proxy.fetch': listing,
    } });
    const conn = await connect(api, { fixedServer: 'https://files.example.com' });
    expect(api.calls('proxy.connect')[0].args).toEqual(['sftpgo', { mode: 'password', server: 'https://files.example.com' }]);
    expect(conn).toEqual({ origin: 'https://files.example.com', entries: 1 });
  });

  it('returns null when the user cancels', async () => {
    const api = fakeApi({ handlers: { 'proxy.connect': async () => ({ connected: false }) } });
    expect(await connect(api)).toBe(null);
    expect(api.calls('proxy.fetch')).toHaveLength(0);
  });

  it('forgets a key SFTPGo refuses', async () => {
    const api = fakeApi({ handlers: {
      'proxy.connect': async () => ({ connected: true, origin: 'https://f.example' }),
      'proxy.fetch': async () => ({ status: 400, ok: false, headers: {}, body: '{"error":"the provided api key is not valid"}' }),
    } });
    await expect(connect(api)).rejects.toMatchObject({ code: 'auth' });
    expect(api.calls('proxy.disconnect')[0].args).toEqual(['sftpgo']);
  });

  it('refuses a key for another server than the admin fixed', async () => {
    const api = fakeApi({ handlers: { 'proxy.connect': async () => ({ connected: true, origin: 'https://evil.example' }) } });
    await expect(connect(api, { fixedServer: 'https://files.example.com' })).rejects.toMatchObject({ code: 'wrong_server' });
    expect(api.calls('proxy.disconnect')).toHaveLength(1);
    const api2 = fakeApi({ handlers: { 'proxy.accounts': async () => [{ credentialId: 'sftpgo', connected: true, origin: 'https://evil.example' }] } });
    await expect(getConnection(api2, { fixedServer: 'https://files.example.com' })).rejects.toMatchObject({ code: 'wrong_server' });
  });

  it('finds the stored account', async () => {
    const api = fakeApi({ handlers: { 'proxy.accounts': async () => [{ credentialId: 'other', connected: true, origin: 'https://x' }, { credentialId: 'sftpgo', connected: true, origin: 'https://f' }] } });
    expect(await getConnection(api, { fixedServer: null })).toEqual({ origin: 'https://f' });
    expect(await getConnection(fakeApi({ handlers: { 'proxy.accounts': async () => [] } }), { fixedServer: null })).toBe(null);
  });
});
