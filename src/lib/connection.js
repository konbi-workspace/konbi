// Connecting SFTPGo with a user API key (SPEC §4 v1). The host draws the
// dialog, the key goes straight to the webmail server, and the plugin only
// learns whether it is connected and to which server.

import { CREDENTIAL, createClient } from './client.js';
import { SftpgoError } from './errors.js';
import { originOf } from './paths.js';

/** The server the administrator fixed (configSchema serverUrl), as an origin, or null. */
export async function adminServer(api) {
  try {
    const config = await api.config.get();
    return originOf(config?.serverUrl) ?? null;
  } catch {
    return null;
  }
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
 * The connected server's origin, or null when not connected. Throws
 * SftpgoError "wrong_server" when the key is for another server than the one
 * the administrator fixed.
 */
export async function getConnection(api, { fixedServer } = {}) {
  const account = await storedAccount(api);
  if (!account?.connected || !account.origin) return null;
  const fixed = fixedServer === undefined ? await adminServer(api) : fixedServer;
  if (fixed && account.origin !== fixed) throw new SftpgoError('wrong_server');
  return { origin: account.origin };
}

/**
 * Checks the key: lists the home folder (SPEC §4 step 3). Returns the number
 * of entries there; throws SftpgoError ("auth" when the key is refused).
 */
export async function checkConnection(api, origin, opts) {
  const entries = await createClient(api, origin, opts).list('/');
  return { entries: entries.length };
}

/**
 * Asks the user for the server and key in the host's dialog, then checks the
 * key. Returns { origin, entries }, or null when the user cancelled. A key
 * SFTPGo refuses is forgotten again, so the next try starts clean.
 */
export async function connect(api, { fixedServer, suggestedServer, clientOpts } = {}) {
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

/** Best-effort cleanup: never throws. */
async function forget(api) {
  try { await api.proxy.disconnect(CREDENTIAL); } catch { /* nothing stored */ }
}

/** Forgets the key here. In v1 it stays valid in SFTPGo until an admin deletes it. */
export async function disconnect(api) {
  await api.proxy.disconnect(CREDENTIAL);
}
