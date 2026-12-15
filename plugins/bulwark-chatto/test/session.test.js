// The real @chatto/client against a fake proxy: what happens when a token expires.
import { afterEach, describe, expect, it } from 'vitest';
import { createClient } from '@chatto/client';
import { SERVER_ID, register, signedIn } from '../src/lib/session.js';
import { proxyFetch, renewal, ticket } from '../src/lib/transport.js';

const CHAT = 'http://chatto:4000';
const original = globalThis.fetch;
afterEach(() => { globalThis.fetch = original; });

let clients = 0;                       // server ids are unique in a process
function setUp(ticketStatus) {
  const urls = [];
  const api = { proxy: { fetch: async (_, url) => { urls.push(url); return { status: ticketStatus, headers: {}, body: '{"ticket":"t"}' }; } } };
  globalThis.fetch = proxyFetch(api, CHAT, original, renewal(() => ticket(api, 'http://service')));
  const client = createClient();
  const id = `${SERVER_ID}-${++clients}`;
  register(client, CHAT, id);
  const renew = () => client.registry.renewServerAuthentication(id, true);
  const signedOut = () => client.registry.sessions.get(id).reauthRequiredAt !== null;
  return { client, urls, renew, signedOut };
}
describe('an expired token', () => {
  it('is renewed, again and again, without asking Chatto', async () => {
    const { client, urls, renew, signedOut } = setUp(200);
    const first = await renew();
    const second = await renew();
    expect(first).toMatch(/^added-by-the-proxy-/);
    expect(second).not.toBe(first);
    expect(signedOut()).toBe(false);
    expect(urls.filter((u) => u.includes('/oauth/'))).toEqual([]);          // other calls may go, not this one
    expect(urls.filter((u) => u === 'http://service/ticket')).toHaveLength(2);
    client.close();
  });
  it('signs out someone the service refuses', async () => {
    const { client, renew, signedOut } = setUp(401);
    expect(await renew()).toBeNull();
    expect(signedOut()).toBe(true);
    client.close();
  });
  it('is tried again while the service is unreachable', async () => {
    const { client, renew, signedOut } = setUp(502);
    await expect(renew()).rejects.toThrow();
    expect(signedOut()).toBe(false);
    client.close();
  });
});

describe('signing in', () => {
  const server = (failures, extra = {}) => ({ calls: 0, ...extra, async ready() { this.calls += 1; if (this.calls <= failures) throw new Error('discarded'); return { viewerId: 'U1' }; } });
  const now = async () => {};
  it('gets past a dropped first read', async () => {
    const s = server(2);
    expect(await signedIn(s, 5, now)).toEqual({ viewerId: 'U1' });
    expect(s.calls).toBe(3);
  });
  it('gives up in the end, and at once when signed out', async () => {
    const never = server(99);
    await expect(signedIn(never, 3, now)).rejects.toThrow('discarded');
    const out = server(99, { sessionEnded: true });
    await expect(signedIn(out, 3, now)).rejects.toThrow('discarded');
    expect([never.calls, out.calls]).toEqual([3, 1]);
  });
});
