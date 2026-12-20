// A lock that arrives while something is under way leaves nothing behind.
import { describe, expect, it } from 'vitest';
import { newAccount } from '../src/crypto/account.js';
import { checkKdf } from '../src/crypto/kdf.js';
import { realVault } from '../src/lib/session.js';

const EMAIL = 'ada@example.org';
const PASSWORD = 'four unrelated plain words';

async function server(account, onRequest) {
  const { registration } = account;
  const answers = {
    '/me': { state: 'ready', email: EMAIL },
    '/identity/accounts/prelogin': { kdf: 0, kdfIterations: 600000 },
    '/identity/connect/token': { access_token: 'a.b.c', refresh_token: 'r', Key: registration.masterPasswordUnlock.masterKeyWrappedUserKey, PrivateKey: registration.userAsymmetricKeys.encryptedPrivateKey },
    '/api/sync': { profile: { id: 'me', organizations: [] }, ciphers: [], folders: [], collections: [] },
    '/api/accounts/revision-date': 1,
  };
  return {
    storage: { get: async () => null, set: async () => {} },
    proxy: {
      accounts: async () => [{ credentialId: 'service', connected: true, origin: 'http://vault.invalid' }],
      fetch: async (credential, url) => {
        const path = new URL(url).pathname;
        await onRequest(path);
        return { status: 200, body: JSON.stringify(answers[path]) };
      },
    },
  };
}

describe('locking while something is under way', () => {
  for (const during of ['/identity/connect/token', '/api/sync', '/api/accounts/revision-date']) {
    it(`during ${during}: unlocking stops and stays locked`, async () => {
      let vault = null;
      vault = realVault(await server(await newAccount(PASSWORD, EMAIL), async (path) => { if (path === during) vault.lock(); }));
      await vault.status();
      await expect(vault.unlock(PASSWORD)).rejects.toMatchObject({ code: 'locked' });
      expect((await vault.status()).state).toBe('locked');
      await expect(vault.checkMaster(PASSWORD)).rejects.toMatchObject({ code: 'locked' });
    });
  }

  it('otherwise opens', async () => {
    const vault = realVault(await server(await newAccount(PASSWORD, EMAIL), async () => {}));
    await vault.status();
    expect((await vault.unlock(PASSWORD)).items).toEqual([]);
    await vault.checkMaster(PASSWORD);
    await expect(vault.checkMaster(`${PASSWORD}!`)).rejects.toMatchObject({ code: 'integrity' });
  });
});

describe('derivation settings from a server', () => {
  it('refuses too few and absurdly many rounds', () => {
    expect(() => checkKdf({ type: 0, iterations: 599999 })).toThrow(expect.objectContaining({ code: 'weak-kdf' }));
    expect(() => checkKdf({ type: 0, iterations: 10_000_001 })).toThrow(expect.objectContaining({ code: 'unsupported' }));
    expect(() => checkKdf({ type: 0, iterations: 2_000_000 })).not.toThrow();
  });
});
