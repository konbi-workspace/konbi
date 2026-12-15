import { describe, expect, it } from 'vitest';
import { installStorage, memoryStorage } from '../src/lib/browser-storage.js';
import { RelaySocket, proxyFetch, relayUrl } from '../src/lib/transport.js';

const CHAT = 'http://chatto:4000';
const proxy = (answer, calls = []) => ({ proxy: { fetch: async (...a) => { calls.push(a); return answer; } } });

describe('requests', () => {
  it('goes through the proxy without any credential of the browser', async () => {
    const calls = [];
    const fetch = proxyFetch(proxy({ status: 200, headers: { 'content-type': 'application/json' }, body: new TextEncoder().encode('{"a":1}').buffer }, calls), CHAT, null);
    const res = await fetch(`${CHAT}/api/connect/x/Y`, { method: 'POST', headers: { Authorization: 'Bearer leak', Cookie: 'c=1', 'Connect-Protocol-Version': '1' }, body: new Uint8Array() });
    expect(await res.json()).toEqual({ a: 1 });
    const [credential, url, init] = calls[0];
    expect([credential, url, init.method]).toEqual(['api', `${CHAT}/api/connect/x/Y`, 'POST']);
    expect(init.headers).toEqual({ 'connect-protocol-version': '1' });
    expect(init.body).toBeInstanceOf(Uint8Array);          // sent even when empty
  });
  it('leaves other addresses alone', async () => {
    const fetch = proxyFetch(proxy(null), CHAT, async (u) => `direct ${u}`);
    expect(await fetch('https://example.org/x')).toBe('direct https://example.org/x');
  });
  it('reports a refused request as a network failure, and an empty answer', async () => {
    await expect(proxyFetch(proxy({ proxyError: 'rate_limited' }), CHAT, null)(`${CHAT}/a`)).rejects.toThrow('rate_limited');
    expect((await proxyFetch(proxy({ status: 204, headers: {}, body: new ArrayBuffer(0) }), CHAT, null)(`${CHAT}/a`)).status).toBe(204);
  });
});

class Socket {
  static last = null;
  constructor(url) { this.url = url; this.sent = []; this.closed = null; Socket.last = this; }
  send(d) { this.sent.push(d); }
  close(code, reason) { this.closed = [code, reason]; }
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('live connection', () => {
  it('opens with the ticket, after the library set its handlers', async () => {
    const s = new RelaySocket(async () => 't k', 'wss://mail.x/chat-relay', Socket);
    s.binaryType = 'arraybuffer';
    const seen = []; s.onopen = () => seen.push('open'); s.onmessage = (m) => seen.push(m.data);
    expect(() => s.send(1)).toThrow();
    await settle();
    expect(Socket.last.url).toBe('wss://mail.x/chat-relay?t=t%20k');
    expect(Socket.last.binaryType).toBe('arraybuffer');
    Socket.last.onopen({}); Socket.last.onmessage({ data: 'frame' }); s.send(2);
    expect([s.readyState, seen, Socket.last.sent]).toEqual([1, ['open', 'frame'], [2]]);
  });
  it('closes like a socket when no ticket can be had', async () => {
    const s = new RelaySocket(async () => { throw new Error('502'); }, 'wss://x', Socket);
    let code; s.onclose = (e) => { code = e.code; };
    await settle();
    expect([s.readyState, code]).toEqual([3, 1006]);
  });
  it('never opens once closed', async () => {
    Socket.last = null;
    const s = new RelaySocket(async () => 't', 'wss://x', Socket);
    let closes = 0; s.onclose = () => { closes += 1; };
    s.close(1000); s.close(1000);
    await settle();
    expect([Socket.last, closes]).toEqual([null, 1]);
  });
  it('is heard closing even when the library dropped its own handler', async () => {
    class Evented extends Socket { addEventListener(_, f) { this.closing = f; } }
    const heard = [];
    const s = new RelaySocket(async () => 't', 'wss://x', Evented, (line) => heard.push(line));
    await settle();
    s.onclose = null;
    Socket.last.onopen({}); Socket.last.closing({ code: 1000, reason: 'bye' });
    expect(heard).toEqual(['open', 'close 1000 bye']);
  });
  it('uses the mail host', () => {
    expect(relayUrl({ protocol: 'https:', host: 'mail.x' })).toBe('wss://mail.x/chat-relay');
  });
});

describe('storage', () => {
  it('replaces storage that throws, keeps storage that works', () => {
    const blocked = {}; const working = memoryStorage();
    Object.defineProperty(blocked, 'localStorage', { get() { throw new Error('SecurityError'); }, configurable: true });
    blocked.sessionStorage = working;
    installStorage(blocked);
    blocked.localStorage.setItem('a', 1);
    expect([blocked.localStorage.getItem('a'), blocked.sessionStorage]).toEqual(['1', working]);
  });
});
