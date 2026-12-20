// konbi: past eight requests at once, a plugin's requests wait their turn instead of failing.
import { beforeEach, describe, it, expect, vi } from 'vitest';
import type { InstalledPlugin } from '../plugin-types';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/browser-navigation', async (orig) => ({
  ...(await orig<typeof import('@/lib/browser-navigation')>()),
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}));

import { MAX_STREAMS_PER_PLUGIN, cancelPluginProxyRequests, proxyCancel, proxyFetch } from '../plugin-sandbox/proxy-client';

const plugin = {
  id: 'photos', name: 'Photos', version: '1.0.0', author: '', description: '', type: 'ui-extension', permissions: ['http:proxy'],
  entrypoint: 'index.js', enabled: true, status: 'running', settings: {}, managed: true,
  credentials: { immich: { label: 'Immich', scope: 'user', inject: { type: 'header', name: 'x-api-key' } } },
} as unknown as InstalledPlugin;

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('proxy requests past eight at once', () => {
  let answers: Array<() => void>;
  beforeEach(() => {
    cancelPluginProxyRequests('photos');
    answers = [];
    apiFetch.mockReset();
    apiFetch.mockImplementation((_url: string, init: { signal: AbortSignal }) => new Promise((resolve, reject) => {
      answers.push(() => resolve(new Response('ok', { status: 200 })));
      init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
  });

  it('waits for a place and then runs, first come first served', async () => {
    const all = Array.from({ length: MAX_STREAMS_PER_PLUGIN + 3 }, (_, i) =>
      proxyFetch(plugin, ['immich', `https://photos.test/${i}`, { streamId: `stream${i}x` }], null));
    await tick();
    expect(apiFetch).toHaveBeenCalledTimes(MAX_STREAMS_PER_PLUGIN);
    answers.shift()!();
    await tick(); await tick();
    expect(apiFetch).toHaveBeenCalledTimes(MAX_STREAMS_PER_PLUGIN + 1);
    expect(String(apiFetch.mock.calls[MAX_STREAMS_PER_PLUGIN][0])).toContain(encodeURIComponent('https://photos.test/8'));
    while (answers.length || apiFetch.mock.calls.length < all.length) { answers.shift()?.(); await tick(); await tick(); }
    const results = await Promise.all(all);
    expect(results.every((r) => r.status === 200 && r.body === 'ok')).toBe(true);
  });

  it('takes a waiting request out of the line when it is cancelled', async () => {
    const all = Array.from({ length: MAX_STREAMS_PER_PLUGIN + 1 }, (_, i) =>
      proxyFetch(plugin, ['immich', `https://photos.test/${i}`, { streamId: `stream${i}y` }], null).catch((e: Error) => e));
    await tick();
    proxyCancel(plugin, `stream${MAX_STREAMS_PER_PLUGIN}y`);
    expect((await all[MAX_STREAMS_PER_PLUGIN]) as { name?: string }).toMatchObject({ name: 'AbortError' });
    answers.shift()!();
    await tick(); await tick();
    expect(apiFetch).toHaveBeenCalledTimes(MAX_STREAMS_PER_PLUGIN);
    cancelPluginProxyRequests('photos');
    await Promise.all(all);
  });
});
