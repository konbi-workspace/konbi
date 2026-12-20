import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

vi.mock('@/lib/admin/plugin-registry', () => ({
  getPlugin: vi.fn(async () => ({ id: 'drive', enabled: true,
    credentials: { sftpgo: { label: 'SFTPGo', scope: 'user', inject: { type: 'header', name: 'X-API-Key', prefix: '' } } } })),
}));
vi.mock('@/lib/admin/plugin-approvals', () => ({ listApprovals: vi.fn(async () => []) }));
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

import { provisionConfig, provisionUserCredential, resetProvision, sign } from '../plugin-secrets/provision';
import { getUserCredential } from '../plugin-secrets/vault';

const SECRET = 'x'.repeat(40);
const user = { username: 'alice', serverUrl: 'https://stalwart.test' };

beforeAll(() => {
  process.env.SESSION_SECRET = 'test-secret-for-the-plugin-vault-0123456789';
  process.env.PLUGIN_SECRETS_DIR = mkdtempSync(path.join(tmpdir(), 'plugin-prov-'));
});
beforeEach(() => {
  resetProvision();
  process.env.PLUGIN_PROVISION_SECRET = SECRET;
  process.env.PLUGIN_PROVISION = JSON.stringify({ 'drive/sftpgo': 'http://hooks:8003/provision' });
});

describe('provisioning', () => {
  it('needs a long secret and a JSON map', () => {
    const env = (secret: string, map: string): NodeJS.ProcessEnv => ({ NODE_ENV: 'test', PLUGIN_PROVISION_SECRET: secret, PLUGIN_PROVISION: map });
    expect(provisionConfig(env('short', '{}'))).toBeNull();
    expect(provisionConfig(env(SECRET, 'nope'))).toBeNull();
  });

  it('signs for a service with its own secret with that one only', () => {
    const own = 'y'.repeat(40);
    const map = JSON.stringify({ 'drive/sftpgo': 'http://hooks:8003/provision', 'vault/service': { url: 'http://vault:8001/provision', secretEnv: 'VAULT_SECRET' } });
    const env = (extra: Record<string, string>): NodeJS.ProcessEnv => ({ NODE_ENV: 'test', PLUGIN_PROVISION_SECRET: SECRET, PLUGIN_PROVISION: map, ...extra });
    expect(provisionConfig(env({ VAULT_SECRET: own }))?.services).toEqual({
      'drive/sftpgo': { url: 'http://hooks:8003/provision', secret: SECRET },
      'vault/service': { url: 'http://vault:8001/provision', secret: own },
    });
    // Never the shared secret in its place.
    expect(Object.keys(provisionConfig(env({}))!.services)).toEqual(['drive/sftpgo']);
    expect(Object.keys(provisionConfig(env({ VAULT_SECRET: 'short' }))!.services)).toEqual(['drive/sftpgo']);
  });

  it('signs the request with the session user and stores the key', async () => {
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      const body = String(init.body);
      expect((init.headers as Record<string, string>)['x-provision-signature']).toBe(sign(SECRET, body));
      expect(JSON.parse(body)).toMatchObject({ pluginId: 'drive', credentialId: 'sftpgo', username: 'alice' });
      return new Response(JSON.stringify({ secret: 'k.1', origin: 'https://files.test', username: 'alice' }), { status: 200 });
    });
    expect(await provisionUserCredential(user, 'drive', 'sftpgo', fetcher as never)).toBe(true);
    expect((await getUserCredential(user, 'drive', 'sftpgo'))?.secret).toBe('k.1');
    expect(await provisionUserCredential(user, 'drive', 'sftpgo', fetcher as never)).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);   // stored: not asked again
  });

  it('does nothing for a credential that isn\'t configured, and backs off after a refusal', async () => {
    const fetcher = vi.fn(async () => new Response('no', { status: 403 }));
    expect(await provisionUserCredential(user, 'drive', 'other', fetcher as never)).toBe(false);
    const bob = { username: 'bob', serverUrl: 'https://stalwart.test' };
    expect(await provisionUserCredential(bob, 'drive', 'sftpgo', fetcher as never)).toBe(false);
    expect(await provisionUserCredential(bob, 'drive', 'sftpgo', fetcher as never)).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
