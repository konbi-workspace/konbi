// One Chatto client per frame.
import { proxyRequest } from './proxy.js';
import { createClient } from '@chatto/client';
import { NOTIFICATION_RECONCILIATION_INTERVAL_MS } from '@chatto/client/server/notifications';
import { setRealtimeSocketFactoryForTests } from '@chatto/client/server/realtimeTransport';
import { emptyServerSession } from '@chatto/client/server/sessions';
import { API, SERVICE, RelaySocket, people, placeholderSession, proxyFetch, relayUrl, renewal, ticket } from './transport.js';
import { tr } from './i18n.js';

export const SERVER_ID = 'konbi';
let session = null;

/** Adds konbi's Chatto to a client, signed in with a session the library can renew. */
export function register(client, origin, id = SERVER_ID) {
  const first = placeholderSession();
  client.registry.addServer(
    { id, url: origin, name: 'Chat', iconUrl: null, addedAt: Date.now() },
    { ...emptyServerSession(), token: first.access_token, refreshToken: first.refresh_token,
      accessTokenExpiresAt: Date.now() + first.expires_in * 1000, refreshTokenExpiresAt: Date.now() + first.refresh_token_expires_in * 1000 },
  );
  const server = client.registry.getStore(id);
  server.retainEvents();
  return server;
}

/** Who is signed in. The library drops a read that was under way when the live snapshot
 * arrived, and reads again by itself: so one failure isn't the end. */
export async function signedIn(server, tries = 15, pause = () => new Promise((r) => setTimeout(r, 1000))) {
  for (let n = 1; ; n += 1) {
    try { return await server.ready(); } catch (error) {
      if (n >= tries || server.sessionEnded || server.closed) throw error;
      await pause();
    }
  }
}

export async function openSession(api, log = () => {}) {
  if (session) return session;
  const accounts = await api.proxy.accounts();
  const origin = (id) => accounts.find((a) => a.credentialId === id && a.connected)?.origin;
  const chat = origin(API);
  const service = origin(SERVICE);
  if (!chat || !service) throw new Error('no-access');
  const getTicket = () => ticket(api, service);
  // The library takes no fetch or socket of the host's in this path: the first is the
  // frame's own fetch for Chatto's address only, the second its test hook (to raise upstream).
  const direct = window.fetch.bind(window);
  window.fetch = proxyFetch(api, chat, direct, renewal(getTicket));
  setRealtimeSocketFactoryForTests(() => {
    log('live: connecting');
    return new RelaySocket(getTicket, relayUrl(window.location), window.WebSocket, (line) => log(`live: ${line}`));
  });
  const client = createClient();
  const server = register(client, chat);
  server.onSessionEnded(() => log(tr('signed out: Chat is no longer available for this account')));
  client.start();
  client.setActiveServer(SERVER_ID);
  // A change whose live notice was lost is read again.
  setInterval(() => { void server.reconcileNotifications()?.catch?.(() => {}); }, NOTIFICATION_RECONCILIATION_INTERVAL_MS);
  // Chat's files, as bytes: the frame has no address of its own for them.
  const read = async (url) => {
    const res = await proxyRequest(api, API, url, { responseType: 'arraybuffer' });
    if (!res || res.proxyError) throw Object.assign(new Error(res?.proxyError || tr('Chat is unreachable')), { status: 0 });
    return res;
  };
  session = { client, server, loadPeople: () => people(api, service), origin: chat, read };
  return session;
}
