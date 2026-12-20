import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as browserNavigation from '@/lib/browser-navigation';
import { useAuthStore, consumeSignedOut, redirectToLogin } from '../auth-store';
import { useAccountStore, type AccountEntry } from '../account-store';

// konbi: with Authelia as the sign-in, one sign-out ends its session too.
vi.mock('@/hooks/use-config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-config')>()),
  getCachedConfig: () => ({ konbiSignInUrl: 'https://auth.example.com' }),
}));

const account = {
  id: 'alice@example.com@mail.example.com', label: 'Alice', serverUrl: 'https://mail.example.com', username: 'alice@example.com',
  authMode: 'basic', cookieSlot: 0, rememberMe: true, displayName: 'Alice', email: 'alice@example.com', avatarColor: '#336699',
  lastLoginAt: 0, isConnected: true, hasError: false, isDefault: true,
} as AccountEntry;
let replaced: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear();
  window.history.pushState({}, '', '/en/mail');
  useAccountStore.setState({ accounts: [account], activeAccountId: account.id, defaultAccountId: account.id });
  useAuthStore.setState({ isAuthenticated: true, authMode: 'basic', activeAccountId: account.id, username: account.username, serverUrl: account.serverUrl, client: null });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })));
  replaced = vi.spyOn(browserNavigation, 'replaceWindowLocation').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const authelia = () => `https://auth.example.com/logout?rd=${encodeURIComponent(`${window.location.origin}/`)}`;

describe('konbi sign-out', () => {
  it.each(['logout', 'logoutAll'] as const)('%s goes straight to Authelia, and nothing leads elsewhere after', async (how) => {
    await useAuthStore.getState()[how]();
    redirectToLogin();                                  // a page's guard, noticing nobody is signed in
    expect(replaced.mock.calls).toEqual([[authelia()]]);
    expect(consumeSignedOut()).toBe(false);             // no note left to sign out a second time
  });

  it.each(['logout', 'logoutAll'] as const)('%s ends the Authelia session while other tabs still see the account', async (how) => {
    const seen: [string, string, number][] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      seen.push([String(url), init?.method ?? 'GET', useAccountStore.getState().accounts.length]);
      return { ok: true, status: 200, json: async () => ({}) };
    }));
    await useAuthStore.getState()[how]();
    expect(seen[0]).toEqual(['/api/auth/konbi', 'DELETE', 1]);
  });

  it('leaves Authelia alone when the session only ran out', async () => {
    await useAuthStore.getState().logout({ endProviderSession: false });
    expect(vi.mocked(fetch).mock.calls.map(([url]) => String(url))).not.toContain('/api/auth/konbi');
    expect(replaced.mock.calls).toEqual([['/en/login']]);
  });
});
