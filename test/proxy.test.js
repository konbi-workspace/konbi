import { describe, expect, it } from 'vitest';
import { proxyRequest } from '../src/lib/proxy.js';

describe('proxy requests', () => {
  it('never runs more than six at once, and all get their answer', async () => {
    let running = 0; let most = 0;
    const api = { proxy: { fetch: async (n) => { most = Math.max(most, ++running); await new Promise((r) => setTimeout(r, 5)); running--; return n; } } };
    const answers = await Promise.all([...Array(20).keys()].map((n) => proxyRequest(api, n)));
    expect(answers).toEqual([...Array(20).keys()]);
    expect(most).toBe(6);
  });
  it('tries again when the webmail is busy, and gives other errors back', async () => {
    let calls = 0;
    const api = { proxy: { fetch: async () => { if (++calls === 1) throw new Error('At most 8 proxy requests at once'); return 'ok'; } } };
    expect(await proxyRequest(api)).toBe('ok');
    await expect(proxyRequest({ proxy: { fetch: async () => { throw new Error('refused'); } } })).rejects.toThrow('refused');
  });
});
