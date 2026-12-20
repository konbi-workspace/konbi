import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { KonbiSignIn } from '@/components/auth/konbi-sign-in';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), login: vi.fn(), replace: vi.fn() }));
vi.mock('next-intl', () => ({ useLocale: () => 'en' }));
vi.mock('@/lib/browser-navigation', () => ({ apiFetch: mocks.fetch }));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: (pick: (s: unknown) => unknown) => pick({ login: mocks.login }) }));

const AUTH = 'https://auth.example.org';
const back = encodeURIComponent('https://mail.example.org/en/login?from_authelia=1');

function at(search: string) {
  vi.stubGlobal('location', { origin: 'https://mail.example.org', pathname: '/en/login', search, replace: mocks.replace });
}
const mount = (signedOut = false) => render(<KonbiSignIn autheliaUrl={AUTH} signedOut={() => signedOut} />);

beforeEach(() => {
  vi.clearAllMocks();
  at('');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('KonbiSignIn', () => {
  it('signs in with the password the server hands out', async () => {
    mocks.fetch.mockResolvedValue(Response.json({ serverUrl: 'https://s', username: 'a@example.org', password: 'p' }));
    mocks.login.mockResolvedValue(true);
    mount();
    await waitFor(() => expect(mocks.login).toHaveBeenCalledWith('https://s', 'a@example.org', 'p', undefined, true));
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('goes to Authelia every time it is unknown, asking to come back marked', async () => {
    mocks.fetch.mockResolvedValue(new Response('{}', { status: 401 }));
    for (let visit = 0; visit < 2; visit++) {
      mount();
      await waitFor(() => expect(mocks.replace).toHaveBeenLastCalledWith(`${AUTH}/?rd=${back}&rm=GET`));
      cleanup();
    }
  });

  it('stops instead of looping when Authelia sent back and it is still unknown', async () => {
    at('?from_authelia=1');
    mocks.fetch.mockResolvedValue(new Response('{}', { status: 401 }));
    mount();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('ends the Authelia session after a sign-out', async () => {
    mount(true);
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith(`${AUTH}/logout?rd=${encodeURIComponent('https://mail.example.org/')}`));
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
