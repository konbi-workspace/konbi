// How @chatto/client reaches Chatto from inside Bulwark's sandbox (SPEC 6.1, 6.3):
// requests through the plugin proxy, which adds the person's token; live updates through
// konbi's relay on the mail host, opened with a one-time ticket.

import { proxyRequest } from './proxy.js';
import { connectEndpoint } from '@chatto/client/api/connect';
import { tr } from './i18n.js';

export const API = 'api';
export const SERVICE = 'tickets';
const NO_BODY = new Set([101, 204, 205, 304]);
// Set by the proxy (or meaningless to it): the browser never holds a Chatto token.
const DROPPED = new Set(['authorization', 'cookie', 'host', 'content-length', 'user-agent']);

/** A fetch for Chatto's origin that goes through api.proxy; other addresses use `direct`.
 * `renew` answers the library's token renewal, which never reaches Chatto. */
export function proxyFetch(api, origin, direct, renew) {
  return async (input, init = {}) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== origin) return direct(input, init);
    if (url.pathname === '/oauth/token') return renew();
    const headers = {};
    request.headers.forEach((value, name) => { if (!DROPPED.has(name)) headers[name] = value; });
    const options = { method: request.method, headers, responseType: 'arraybuffer', signal: init.signal ?? undefined };
    if (!['GET', 'HEAD'].includes(request.method)) options.body = new Uint8Array(await request.arrayBuffer());
    const res = await proxyRequest(api, API, request.url, options);
    if (!res || res.proxyError) throw new TypeError(res?.proxyError || tr('Chat is unreachable'));
    return new Response(NO_BODY.has(res.status) ? null : res.body, { status: res.status, headers: res.headers });
  };
}

/**
 * Chat's API for code outside the page's own client (the background, a dialog): the
 * library's requests of `scope` (the frame) to Chat go through the proxy until
 * `restore()`. Throws "no-access" for someone without Chat.
 */
export async function connectChat(api, scope) {
  const accounts = await api.proxy.accounts();
  const origin = (id) => accounts.find((a) => a.credentialId === id && a.connected)?.origin;
  const chat = origin(API);
  const service = origin(SERVICE);
  if (!chat || !service) throw new Error('no-access');
  const direct = scope.fetch.bind(scope);
  scope.fetch = proxyFetch(api, chat, direct, renewal(() => ticket(api, service)));
  return { config: { baseUrl: connectEndpoint(chat), bearerToken: 'added-by-the-proxy' }, restore: () => { scope.fetch = direct; } };
}

/** A one-time ticket for the live connection. */
export async function ticket(api, serviceOrigin) {
  const res = await proxyRequest(api, SERVICE, `${serviceOrigin}/ticket`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
  if (!res || res.proxyError || res.status !== 200) {
    throw Object.assign(new Error(res?.proxyError || `ticket: HTTP ${res?.status}`), { status: res?.status });
  }
  return JSON.parse(res.body).ticket;
}

/** { people: the colleagues' mail addresses by login (their colours are Mail's), web:
 * Chat's public address, which links to places in it start with }. */
export async function people(api, serviceOrigin) {
  const res = await proxyRequest(api, SERVICE, `${serviceOrigin}/people`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
  if (!res || res.proxyError || res.status !== 200) throw new Error(res?.proxyError || `people: HTTP ${res?.status}`);
  const { people: addresses, web } = JSON.parse(res.body);
  return { people: addresses, web };
}

// The browser holds no Chatto token. The library still needs a sign-in it can renew: when
// a token expires, Chatto ends the live connection, and a library with a key it can't
// renew stops for good. So the plugin gives it placeholders and answers renewals itself.
const LIFETIME = 24 * 3600;
let renewals = 0;
export function placeholderSession() {
  renewals += 1;
  return { access_token: `added-by-the-proxy-${renewals}`, refresh_token: 'held-by-the-service', expires_in: LIFETIME, refresh_token_expires_in: 90 * LIFETIME };
}

/** The answer to a renewal: granted while the account service still gives this person a
 * ticket; refused (the library signs out) when it says no; otherwise to be tried again. */
export function renewal(getTicket) {
  const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  return async () => {
    try { await getTicket(); } catch (error) {
      if (error.status === 401 || error.status === 403) return answer(400, { error: 'invalid_grant' });
      return answer(503, { error: 'temporarily_unavailable' });
    }
    return answer(200, placeholderSession());
  };
}

/** What @chatto/client uses of a WebSocket, opened once a ticket has arrived. */
export class RelaySocket {
  readyState = 0;
  binaryType = 'blob';
  onopen = null;
  onmessage = null;
  onerror = null;
  onclose = null;
  #socket = null;
  #closed = false;

  #watch;

  /** `watch(line)` hears what happens, whatever the library does with the handlers. */
  constructor(getTicket, relayUrl, Socket = globalThis.WebSocket, watch = () => {}) {
    this.#watch = watch;
    this.#open(getTicket, relayUrl, Socket);
  }

  async #open(getTicket, relayUrl, Socket) {
    try {
      const t = await getTicket();
      if (this.#closed) return;
      const socket = new Socket(`${relayUrl}?t=${encodeURIComponent(t)}`);
      socket.binaryType = this.binaryType;
      socket.onopen = (e) => { this.readyState = 1; this.#watch('open'); this.onopen?.(e); };
      socket.onmessage = (e) => this.onmessage?.(e);
      socket.onerror = (e) => this.onerror?.(e);
      // addEventListener: the library clears onclose before closing on its own.
      socket.addEventListener?.('close', (e) => this.#watch(`close ${e.code} ${e.reason}`.trim()));
      socket.onclose = (e) => { this.readyState = 3; this.onclose?.(e); };
      this.#socket = socket;
    } catch (error) {
      if (this.#closed) return;
      this.readyState = 3;
      this.onerror?.(error);
      this.onclose?.({ code: 1006, reason: '', wasClean: false });
    }
  }

  send(data) {
    if (this.readyState !== 1) throw new Error('The live connection is not open');
    this.#socket.send(data);
  }

  close(code, reason) {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#socket) { this.readyState = 2; this.#socket.close(code, reason); return; }
    this.readyState = 3;
    queueMicrotask(() => this.onclose?.({ code: code ?? 1000, reason: reason ?? '', wasClean: true }));
  }
}

/** The relay's address: on the mail host the frame was loaded from. */
export const relayUrl = (location) => `${location.protocol === 'http:' ? 'ws' : 'wss'}://${location.host}/chat-relay`;
