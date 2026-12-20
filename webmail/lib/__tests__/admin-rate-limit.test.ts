import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The per-IP key is X-Forwarded-For, which a client writes itself when the
// app is reachable without a reverse proxy: a fresh forged address used to
// mean a fresh bucket of five guesses, without end.

async function load() {
  vi.resetModules();
  // The counters live in the store on globalThis now, not in the module.
  (await import('@/lib/shared-store/local')).resetLocalStoreForTests();
  return import('@/lib/admin/rate-limit');
}

describe('admin login rate limit', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('allows thirty attempts per address', async () => {
    const { checkRateLimit } = await load();
    for (let i = 0; i < 30; i++) expect((await checkRateLimit('203.0.113.1')).allowed).toBe(true);
    expect((await checkRateLimit('203.0.113.1')).allowed).toBe(false);
    expect((await checkRateLimit('203.0.113.2')).allowed).toBe(true);
  });

  it('stops rotating forged addresses at the global ceiling', async () => {
    const { checkRateLimit } = await load();
    let allowed = 0;
    for (let i = 0; i < 600; i++) {
      if ((await checkRateLimit(`198.51.${Math.floor(i / 250)}.${i % 250}`)).allowed) allowed++;
    }
    expect(allowed).toBe(300);
    expect((await checkRateLimit('192.0.2.77')).allowed).toBe(false);
  });

  it('opens again after the window', async () => {
    const { checkRateLimit } = await load();
    for (let i = 0; i < 400; i++) await checkRateLimit(`198.51.${Math.floor(i / 250)}.${i % 250}`);
    vi.advanceTimersByTime(15 * 60 * 1000 + 1);
    expect((await checkRateLimit('192.0.2.77')).allowed).toBe(true);
  });
});
