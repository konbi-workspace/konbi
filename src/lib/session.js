// The person's real vault: vault-service through Bulwark's proxy (SPEC 6). Keys and
// decrypted values live only in this closure; lock() drops them. Same interface as
// lib/sample.js.
import { kdfFrom, newAccount, organisationKeys, unlockWith } from '../crypto/account.js';
import { VaultError } from '../crypto/errors.js';
import { ApiError, client } from '../api/client.js';
import { decryptFolder, decryptItem, encryptFolder, encryptItem, newDeviceId } from '../model/items.js';

export const CREDENTIAL = 'service';
const DEVICE = 'vault.device';

/** `send` for the API client, through the proxy to vault-service. */
function proxySend(api, origin) {
  return async (method, path, { headers, body }) => {
    const init = { method, headers, responseType: 'text' };
    if (body !== undefined) init.body = body;
    const res = await api.proxy.fetch(CREDENTIAL, origin + path, init);
    if (!res || res.proxyError) throw new ApiError(0, res?.proxyError ?? 'unreachable');
    return { ok: res.status >= 200 && res.status < 300, status: res.status, text: async () => (typeof res.body === 'string' ? res.body : '') };
  };
}

async function originOf(api) {
  const accounts = await api.proxy.accounts();
  const found = (Array.isArray(accounts) ? accounts : []).find((a) => a.credentialId === CREDENTIAL);
  if (!found?.connected || !found.origin) throw new ApiError(0, 'unavailable');
  return String(found.origin).replace(/\/+$/, '');
}

export function realVault(api) {
  let link = null;        // { send, vault } once the server is known
  let keys = null;        // { userKey, organisations } while unlocked
  let refreshToken = null;
  let userId = null;
  let revision = null;
  let email = null;
  let data = null;        // { items, folders } decrypted

  async function connect() {
    if (!link) {
      const send = proxySend(api, await originOf(api));
      link = { send, vault: client(send) };
    }
    return link;
  }

  /** vault-service's own routes. */
  async function service(method, path, body) {
    const { send } = await connect();
    const answer = await send(method, path, {
      headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
    });
    const raw = await answer.text();
    let parsed = null;
    try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
    if (!answer.ok) throw new ApiError(answer.status, parsed?.error ?? `${answer.status}`);
    return parsed;
  }

  async function device() {
    let id = await api.storage.get(DEVICE);
    if (!id) { id = newDeviceId(); await api.storage.set(DEVICE, id); }
    return id;
  }

  /** A call that renews the session once when it has ended. */
  async function withSession(call) {
    const { vault } = await connect();
    if (!keys) throw new VaultError('locked');
    try {
      return await call(vault);
    } catch (error) {
      if (error.status !== 403 || !refreshToken) throw error;
      const renewed = await vault.refresh(refreshToken).catch(() => { throw new VaultError('ended'); });
      refreshToken = renewed.refresh_token ?? refreshToken;
      return call(vault);
    }
  }

  async function load() {
    const sync = await withSession((v) => v.sync());
    const organisations = keys.privateKey ? await organisationKeys(keys.privateKey, sync.profile.organizations) : {};
    keys = { ...keys, organisations };
    userId = sync.profile.id;
    revision = await withSession((v) => v.revision());
    data = {
      items: await Promise.all((sync.ciphers ?? []).map((c) => decryptItem(c, keys))),
      folders: await Promise.all((sync.folders ?? []).map((f) => decryptFolder(f, keys.userKey))),
    };
    return data;
  }

  function lock() {
    keys = null; refreshToken = null; userId = null; revision = null; data = null;
    link?.vault.forget();
  }

  async function unlock(password) {
    const { vault } = await connect();
    const kdf = kdfFrom(await vault.prelogin(email));
    const unlocking = await unlockWith(password, email, kdf);
    let session;
    try {
      session = await vault.signIn(email, unlocking.hash, await device());
    } catch (error) {
      // Vaultwarden answers 400 for a wrong password; say nothing more about the account.
      if (error.status === 400) throw new VaultError('integrity');
      throw error;
    }
    keys = await unlocking.open({ key: session.Key, privateKey: session.PrivateKey });
    refreshToken = session.refresh_token;
    try {
      return await load();
    } catch (error) {
      lock();
      throw error;
    }
  }

  const reload = async () => load();

  return {
    sample: false,
    async status() {
      const me = await service('GET', '/me');
      email = me.email;
      if (me.state === 'ready') return { state: keys ? 'open' : 'locked', email };
      return { state: me.state, email };
    },
    async create(password) {
      const made = await newAccount(password, email);
      await service('POST', '/register', made.registration);
      return unlock(password);
    },
    unlock,
    lock,
    /** New contents when the server's copy changed, else null. */
    async refresh() {
      if (!keys) return null;
      const latest = await withSession((v) => v.revision());
      return latest === revision ? null : load();
    },
    async save(item) {
      const body = await encryptItem(item, keys, userId);
      const saved = await withSession((v) => (item.id ? v.updateItem(item.id, body) : v.createItem(body)));
      return { ...(await reload()), id: saved.id };
    },
    async trash(id) { await withSession((v) => v.trashItem(id)); return reload(); },
    async restore(id) { await withSession((v) => v.restoreItem(id)); return reload(); },
    async remove(id) { await withSession((v) => v.deleteItem(id)); return reload(); },
    async saveFolder(name, id) {
      const body = await encryptFolder(name, keys.userKey);
      await withSession((v) => (id ? v.updateFolder(id, body) : v.createFolder(body)));
      return reload();
    },
    async removeFolder(id) { await withSession((v) => v.deleteFolder(id)); return reload(); },
  };
}
