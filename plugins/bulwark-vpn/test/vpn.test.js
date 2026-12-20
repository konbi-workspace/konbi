import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { vpnClient } from '../src/lib/vpn.js';
import { bytes, fileName } from '../src/lib/format.js';

const api = (status, body, accounts = [{ credentialId: 'service', connected: true, origin: 'http://vpn-service:8000/' }]) => ({
  proxy: { accounts: async () => accounts, fetch: vi.fn(async () => ({ status, body: JSON.stringify(body) })) },
});

describe('vpn-service through the proxy', () => {
  it('asks it for my devices and adds one', async () => {
    const host = api(200, { devices: [] });
    await vpnClient(host).mine();
    await vpnClient(host).add('Phone');
    expect(host.proxy.fetch.mock.calls.map((c) => [c[2].method, c[1], c[2].body])).toEqual([
      ['GET', 'http://vpn-service:8000/me', undefined],
      ['POST', 'http://vpn-service:8000/devices', '{"name":"Phone"}'],
    ]);
  });

  it('keeps ad blocking and the sites never blocked', async () => {
    const host = api(200, { ok: true });
    const vpn = vpnClient(host);
    await vpn.adblock(false);
    await vpn.allow('example.org');
    await vpn.disallow('example.org');
    expect(host.proxy.fetch.mock.calls.map((c) => [c[2].method, c[1], c[2].body])).toEqual([
      ['PUT', 'http://vpn-service:8000/adblock', '{"on":false}'],
      ['POST', 'http://vpn-service:8000/allowed', '{"domain":"example.org"}'],
      ['DELETE', 'http://vpn-service:8000/allowed/example.org', undefined],
    ]);
  });

  it('says why something was refused', async () => {
    await expect(vpnClient(api(409, { error: 'name taken' })).add('x')).rejects.toMatchObject({ status: 409, code: 'name taken' });
    await expect(vpnClient(api(200, {}, [])).mine()).rejects.toMatchObject({ status: 403 });
  });
});

describe('formats', () => {
  it('names a file WireGuard accepts', () => {
    expect(fileName('Téléphone de Zoé, le neuf')).toBe('Telephone-de-Zo.conf');
    expect(fileName('***')).toBe('vpn.conf');
    expect(bytes(1500, 'en')).toBe('1.5 kB');
  });

  it('has the same words in both languages', () => {
    const { locales } = JSON.parse(readFileSync('manifest.json', 'utf8'));
    expect(Object.keys(locales.fr)).toEqual(Object.keys(locales.en));
  });
});
