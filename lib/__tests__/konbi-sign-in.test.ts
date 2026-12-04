// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stalwart = vi.hoisted(() => ({
  session: vi.fn(),
  call: vi.fn(),
  create: vi.fn(),
  revoke: vi.fn(),
}));
vi.mock('@/lib/stalwart/jmap-api', () => ({ fetchJmapSession: stalwart.session }));
vi.mock('@/lib/impersonation/app-password', () => ({
  callStalwart: stalwart.call,
  createAppPassword: stalwart.create,
  masterAuthHeader: (mailbox: string, user: string) => `Basic ${mailbox}%${user}`,
  revokeImpersonationCredential: stalwart.revoke,
}));

import { askAuthelia, autheliaCookie, endAutheliaSession, isMailboxAddress, openMailbox, readKonbiSignInConfig } from '@/lib/konbi/sign-in';

const env = {
  KONBI_AUTHELIA_URL: 'http://authelia:9091/',
  KONBI_AUTHELIA_PUBLIC_URL: 'https://auth.example.org',
  KONBI_WEBMAIL_URL: 'https://mail.example.org',
  KONBI_SIGN_IN_MASTER_USER: 'webmail@example.org',
  KONBI_SIGN_IN_MASTER_PASSWORD: 'secret',
} as unknown as NodeJS.ProcessEnv;
const config = readKonbiSignInConfig(env)!;

describe('configuration', () => {
  it('is off unless every value is set', () => {
    for (const name of Object.keys(env)) expect(readKonbiSignInConfig({ ...env, [name]: '' })).toBeNull();
    expect(config.autheliaUrl).toBe('http://authelia:9091');
  });
});

describe('autheliaCookie', () => {
  it('hands over the value as sent, percent signs included', () => {
    for (const value of ['ab%zz#^*$!', 'ab%41cd', 'tail%', 'a=b']) {
      expect(autheliaCookie(`x=1; authelia_session=${value}; y=%20`)).toBe(value);
    }
  });

  it('reads only its own cookie', () => {
    for (const header of [null, '', 'xauthelia_session=1; authelia_session_2=2', 'authelia_session']) {
      expect(autheliaCookie(header)).toBeUndefined();
    }
  });
});

describe('endAutheliaSession', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('signs the cookie out under Authelia\'s public host', async () => {
    fetchMock.mockResolvedValue(new Response('{"status":"OK"}', { status: 200 }));
    await endAutheliaSession(config, 'abc', '10.0.0.1');
    const [url, init] = fetchMock.mock.calls[0];
    expect([url, init.method]).toEqual(['http://authelia:9091/api/logout', 'POST']);
    expect(init.headers).toMatchObject({ Cookie: 'authelia_session=abc', 'X-Forwarded-Host': 'auth.example.org', 'X-Forwarded-Proto': 'https' });
  });

  it('asks nothing without a cookie, and fails when Authelia does', async () => {
    await endAutheliaSession(config, undefined, '');
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
    await expect(endAutheliaSession(config, 'abc', '')).rejects.toThrow('500');
  });
});

describe('askAuthelia', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  const reply = (status: number, headers: Record<string, string> = {}) => fetchMock.mockResolvedValue(new Response(null, { status, headers }));

  it('sends only the Authelia cookie, for the configured webmail address', async () => {
    reply(200, { 'Remote-User': 'alice', 'Remote-Email': 'Alice@Example.org' });
    await expect(askAuthelia(config, 'abc', '10.0.0.1')).resolves.toEqual({ state: 'signed-in', user: 'alice', mailbox: 'alice@example.org' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://authelia:9091/api/authz/forward-auth');
    expect(init.headers).toEqual({
      Cookie: 'authelia_session=abc', 'X-Forwarded-Method': 'GET', 'X-Forwarded-Proto': 'https',
      'X-Forwarded-Host': 'mail.example.org', 'X-Forwarded-URI': '/', 'X-Forwarded-For': '10.0.0.1',
    });
    expect(init.redirect).toBe('manual');
  });

  it('knows nobody without a cookie, without asking', async () => {
    for (const cookie of [undefined, '', 'a; other=1', 'a\r\nX: y']) {
      await expect(askAuthelia(config, cookie, '')).resolves.toEqual({ state: 'signed-out' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([[401, 'signed-out'], [302, 'signed-out'], [403, 'refused']])('reads HTTP %i as %s', async (status, state) => {
    reply(status);
    await expect(askAuthelia(config, 'abc', '')).resolves.toEqual({ state });
  });

  it('needs a name and an address', async () => {
    reply(200);
    await expect(askAuthelia(config, 'abc', '')).resolves.toEqual({ state: 'signed-out' });
  });

  it('fails when Authelia does', async () => {
    reply(500);
    await expect(askAuthelia(config, 'abc', '')).rejects.toThrow('500');
  });
});

describe('isMailboxAddress', () => {
  it('refuses what would change the master login', () => {
    expect(isMailboxAddress('alice@example.org', config.masterUser)).toBe(true);
    for (const bad of ['alice', 'a%bob@example.org', 'a@example.org%x', 'a:b@example.org', 'WebMail@example.org', 'a@b@c']) {
      expect(isMailboxAddress(bad, config.masterUser)).toBe(false);
    }
  });
});

describe('openMailbox', () => {
  const now = new Date('2026-11-30T12:00:00.500Z');
  let passwords: Record<string, unknown>[];
  let destroyed: string[];
  beforeEach(() => {
    destroyed = [];
    passwords = [
      { id: 'own-new', description: 'konbi sign-in b', createdAt: '2026-11-30T10:00:00Z', expiresAt: '2026-11-30T22:00:00Z' },
      { id: 'phone', description: 'My phone', createdAt: '2020-01-01T00:00:00Z', expiresAt: '2020-01-02T00:00:00Z' },
      { id: 'own-old', description: 'konbi sign-in a', createdAt: '2026-11-30T09:00:00Z', expiresAt: '2026-11-30T21:00:00Z' },
      { id: 'own-expired', description: 'konbi sign-in c', createdAt: '2026-11-29T09:00:00Z', expiresAt: '2026-11-29T21:00:00Z' },
    ];
    stalwart.session.mockReset().mockResolvedValue({ username: 'alice@example.org' });
    stalwart.create.mockReset().mockResolvedValue({ id: 'made', secret: 'app-secret' });
    stalwart.call.mockReset().mockImplementation(async (_url, _auth, [method, args]) => {
      if (method === 'x:AppPassword/get') return { list: passwords };
      destroyed.push(...(args.destroy as string[]));
      return {};
    });
  });

  it('makes a password that expires, removing only its own expired ones', async () => {
    await expect(openMailbox(config, 'https://s', 'alice@example.org', now)).resolves.toEqual({ id: 'made', secret: 'app-secret', username: 'alice@example.org' });
    expect(destroyed).toEqual(['own-expired']);
    expect(stalwart.create.mock.calls[0][0]).toMatchObject({ authHeader: 'Basic alice@example.org%webmail@example.org', expiresAt: '2026-12-01T00:00:00Z' });
    expect(stalwart.create.mock.calls[0][0].description).toMatch(/^konbi sign-in 2026-11-30 [0-9a-f]{8}$/);
  });

  it('at the limit, gives up the oldest of its own', async () => {
    stalwart.create.mockRejectedValueOnce(new Error('overQuota'));
    await openMailbox(config, 'https://s', 'alice@example.org', now);
    expect(destroyed).toEqual(['own-expired', 'own-old']);
    expect(stalwart.create).toHaveBeenCalledTimes(2);
  });

  it("never removes the person's own passwords", async () => {
    passwords = [passwords[1]];
    stalwart.create.mockRejectedValue(new Error('overQuota'));
    await expect(openMailbox(config, 'https://s', 'alice@example.org', now)).rejects.toThrow('overQuota');
    expect(destroyed).toEqual([]);
  });

  it('refuses when the server opens another mailbox', async () => {
    stalwart.session.mockResolvedValue({ username: 'bob@example.org' });
    await expect(openMailbox(config, 'https://s', 'alice@example.org', now)).rejects.toThrow('did not open');
    expect(stalwart.create).not.toHaveBeenCalled();
  });
});
