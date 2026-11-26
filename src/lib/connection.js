// Connecting SFTPGo. Two ways (SPEC §4):
//
// - Sign-in (default): the host's dialog approves the server, the plugin opens
//   konbi's "Connect SFTPGo" page (served next to SFTPGo, behind Authelia), the
//   user clicks Allow, and the plugin polls until the proxy has captured the
//   new API key. The plugin never sees the key.
// - Key: the user pastes an API key an admin issued, in the host's dialog.
//
// Pattern from Bulwark's Nextcloud plugin (AGPL-3.0).

import { CREDENTIAL, createClient, parseJson, sftpgoRequest } from './client.js';
import { SftpgoError } from './errors.js';
import { originOf } from './paths.js';

export const POLL_INTERVAL_MS = 2000;
export const POLL_TIMEOUT_MS = 10 * 60 * 1000;
export const FLOW_PATH = '/konbi-connect';

/** The admin settings that matter here: the fixed server, and whether sign-in is offered. */
export async function adminConfig(api) {
  let config = null;
  try { config = await api.config.get(); } catch { /* defaults */ }
  return {
    server: originOf(config?.serverUrl) ?? null,
    signIn: config?.signIn !== false,
  };
}

/** The server the administrator fixed (configSchema serverUrl), as an origin, or null. */
export async function adminServer(api) {
  return (await adminConfig(api)).server;
}

/** The stored account for this plugin, connected or not, or null. */
export async function storedAccount(api) {
  try {
    const list = await api.proxy.accounts();
    return (Array.isArray(list) ? list.find((a) => a.credentialId === CREDENTIAL) : null) ?? null;
  } catch {
    return null;
  }
}

/**
 * The connected server's origin (and username when known), or null when not
 * connected. Throws "wrong_server" when the key is for another server than the
 * one the administrator fixed.
 */
export async function getConnection(api, { fixedServer } = {}) {
  const account = await storedAccount(api);
  if (!account?.connected || !account.origin) return null;
  const fixed = fixedServer === undefined ? await adminServer(api) : fixedServer;
  if (fixed && account.origin !== fixed) throw new SftpgoError('wrong_server');
  return { origin: account.origin, ...(account.username ? { username: account.username } : {}) };
}

/** Checks the key by listing the home folder. Returns { entries }; throws SftpgoError. */
export async function checkConnection(api, origin, opts) {
  const entries = await createClient(api, origin, opts).list('/');
  return { entries: entries.length };
}

/** Best-effort cleanup: never throws. */
async function forget(api) {
  try { await api.proxy.disconnect(CREDENTIAL); } catch { /* nothing stored */ }
}

/**
 * Key mode: the host's dialog asks for the server and an API key, then the key
 * is checked. Returns { origin, entries }, or null when the user cancelled.
 */
export async function connectWithKey(api, { fixedServer, suggestedServer, clientOpts } = {}) {
  const server = fixedServer || suggestedServer || undefined;
  const result = await api.proxy.connect(CREDENTIAL, { mode: 'password', ...(server ? { server } : {}) });
  const origin = result?.connected ? originOf(result.origin) : null;
  if (!origin) return null;
  if (fixedServer && origin !== fixedServer) {
    await forget(api);
    throw new SftpgoError('wrong_server');
  }
  try {
    return { origin, ...(await checkConnection(api, origin, clientOpts)) };
  } catch (err) {
    if (err instanceof SftpgoError && err.code === 'auth') await forget(api);
    throw err;
  }
}

/** Sign-in step 1: the host's dialog, where the user approves the server. Returns its origin, or null. */
export async function approveServer(api, { fixedServer, suggestedServer } = {}) {
  const server = fixedServer || suggestedServer || undefined;
  const result = await api.proxy.connect(CREDENTIAL, { mode: 'signin', ...(server ? { server } : {}) });
  const origin = result?.origin ? originOf(result.origin) : null;
  if (!origin) return null;
  if (fixedServer && origin !== fixedServer) {
    await forget(api);
    throw new SftpgoError('wrong_server');
  }
  return origin;
}

/** Sign-in step 2: start a flow on the server. Returns { loginUrl, endpoint, token, code }. */
export async function startFlow(api, origin, opts) {
  let res;
  try {
    res = await sftpgoRequest(api, `${origin}${FLOW_PATH}/flow`, { method: 'POST', responseType: 'text' }, opts);
  } catch (err) {
    // No connect service next to this SFTPGo: the admin must hand out keys.
    if (err instanceof SftpgoError && (err.code === 'not_found' || err.code === 'forbidden')) throw new SftpgoError('no_signin', { status: err.status });
    throw err;
  }
  const data = parseJson(res.body);
  const loginUrl = data?.login_url;
  const endpoint = data?.poll_endpoint;
  const token = data?.poll_token;
  const code = typeof data?.code === 'string' ? data.code : '';
  if (typeof loginUrl !== 'string' || typeof endpoint !== 'string' || typeof token !== 'string' || !token) {
    throw new SftpgoError('bad_answer', { detail: 'flow' });
  }
  // The page and the poll must be on the approved server: the proxy only sends there.
  if (originOf(loginUrl) !== origin || originOf(endpoint) !== origin) throw new SftpgoError('blocked', { detail: endpoint });
  return { loginUrl, endpoint, token, code };
}

const sleepFor = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new SftpgoError('cancelled')); }, { once: true });
});

/**
 * Sign-in step 3: wait until the user allowed it. The proxy captures the key
 * from the answer ({ api_key, username }) and stores it; resolves then.
 */
export async function pollFlow(api, { endpoint, token }, { signal, intervalMs = POLL_INTERVAL_MS, timeoutMs = POLL_TIMEOUT_MS, sleep = sleepFor, now = Date.now } = {}) {
  const started = now();
  for (;;) {
    if (signal?.aborted) throw new SftpgoError('cancelled');
    const res = await sftpgoRequest(api, endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      responseType: 'text',
      capture: { secret: 'api_key', username: 'username' },
      signal,
    }, { accept: [403, 404, 410], sleep: async () => {} });
    if (res.status === 200) {
      let data = res.body;
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = null; } }
      if (data?.captured) return true;
      throw new SftpgoError('bad_answer', { detail: 'no key' });
    }
    if (res.status === 403) throw new SftpgoError('denied');
    if (res.status === 410 || now() - started > timeoutMs) throw new SftpgoError('login_expired');
    await sleep(intervalMs, signal);
  }
}

/**
 * Forgets the key here, after asking the connect service to delete it in
 * SFTPGo (works for keys from the sign-in and for admin-issued ones).
 */
export async function disconnect(api) {
  const account = await storedAccount(api);
  if (account?.connected && account.origin) {
    await sftpgoRequest(api, `${account.origin}${FLOW_PATH}/revoke`, { method: 'POST', responseType: 'text' }).catch(() => {});
  }
  await api.proxy.disconnect(CREDENTIAL);
}
