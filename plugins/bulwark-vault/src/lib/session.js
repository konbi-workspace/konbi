// The person's real vault: vault-service through Bulwark's proxy (SPEC 6). Keys and
// decrypted values live only in this closure; lock() drops them. Same interface as
// lib/sample.js.
import { kdfFrom, newAccount, organisationKeys, rewrap, unlockWith } from '../crypto/account.js';
import { VaultError } from '../crypto/errors.js';
import { ApiError, client } from '../api/client.js';
import { decryptFolder, decryptItem, encryptFolder, encryptItem, itemKey, newDeviceId } from '../model/items.js';
import { random } from '../crypto/bytes.js';
import { decryptBytes, encryptBytes, encryptText, symmetricKey } from '../crypto/symmetric.js';
import { decryptFile, encryptFile } from '../crypto/file.js';
import { protect, toBitwarden } from '../model/export.js';
import { importFolders } from '../model/import.js';
import { MAX_ATTACHMENT_BYTES } from './limits.js';
import { decryptCollections, sharing } from './shared.js';
import { OWNER, ADMIN, confirmedOwners } from '../model/shared.js';

/** Vaultwarden refuses a longer encrypted note, and with it a whole import. */
const MAX_ENCRYPTED_NOTE = 10000;

export const CREDENTIAL = 'service';
const DEVICE = 'vault.device';
const REMEMBER = 'vault.remember';       // lets this browser skip the second step for 30 days
const AUTHENTICATOR = 0;
const REMEMBERED = 5;
const RECOVERY = 8;

/** `send` for the API client, through the proxy to vault-service. */
function proxySend(api, origin) {
  return async (method, path, { headers, body, binary }) => {
    const init = { method, headers, responseType: binary ? 'arraybuffer' : 'text' };
    if (body !== undefined) init.body = body;
    const res = await api.proxy.fetch(CREDENTIAL, origin + path, init);
    if (!res || res.proxyError) throw new ApiError(0, res?.proxyError ?? 'unreachable');
    const text = async () => (typeof res.body === 'string' ? res.body : res.body ? new TextDecoder().decode(res.body) : '');
    return { ok: res.status >= 200 && res.status < 300, status: res.status, text, bytes: async () => res.body };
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
  let proof = null;       // what shows a typed password is the master password
  let profile = null;     // the account as the last sync described it
  let creator = false;    // may this person create a shared vault?
  let address = null;     // the konbi address now, which the vault may not be under yet
  let epoch = 0;          // each lock starts a new one: what was under way before it is dropped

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

  /** After anything that took time: nothing is kept if the vault was locked meanwhile. */
  const unlockedSince = (start) => { if (start !== epoch) throw new VaultError('locked'); };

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
    const start = epoch;
    const sync = await withSession((v) => v.sync());
    unlockedSince(start);
    const organisations = keys.privateKey ? await organisationKeys(keys.privateKey, sync.profile.organizations) : {};
    unlockedSince(start);
    keys = { ...keys, organisations };
    const latest = await withSession((v) => v.revision());
    const vaults = await Promise.all((sync.profile.organizations ?? []).map(async (o) => {
      const entry = { id: o.id, name: o.name, type: o.type, manages: o.type === OWNER || o.type === ADMIN };
      // How many owners it has decides whether it may be filled: only owners can count.
      if (entry.manages) entry.owners = await withSession((v) => v.members(o.id)).then((m) => confirmedOwners(m.data), () => 0);
      return entry;
    }));
    unlockedSince(start);
    const held = keys;
    const next = {
      items: await Promise.all((sync.ciphers ?? []).map((c) => decryptItem(c, held))),
      folders: await Promise.all((sync.folders ?? []).map((f) => decryptFolder(f, held.userKey))),
      organisations: vaults,
      collections: await decryptCollections(sync.collections, held.organisations),
      waiting: (sync.profile.organizationsNew ?? []).filter((o) => o.status === 1).map((o) => ({ id: o.id, name: o.name })),
      creator,
      userId: sync.profile.id,
    };
    unlockedSince(start);
    userId = sync.profile.id;
    revision = latest;
    profile = sync.profile;
    data = next;
    return data;
  }

  function lock() {
    epoch += 1;
    keys = null; refreshToken = null; userId = null; revision = null; data = null; proof = null; profile = null;
    link?.vault.forget();
  }

  /** `second`: { code, recovery, remember } once the server has asked for a second step. */
  async function unlock(password, second) {
    const start = epoch;
    const { vault } = await connect();
    const kdf = kdfFrom(await vault.prelogin(email));
    const unlocking = await unlockWith(password, email, kdf);
    const known = await api.storage.get(REMEMBER);
    let step;
    if (second?.code) step = { provider: second.recovery ? RECOVERY : AUTHENTICATOR, token: second.code.replace(/\s+/g, ''), remember: !!second.remember && !second.recovery };
    else if (known?.email === email) step = { provider: REMEMBERED, token: known.token, remember: false };
    let session;
    try {
      session = await vault.signIn(email, unlocking.hash, await device(), step);
    } catch (error) {
      if (error.status !== 400) throw error;
      if (error.data?.TwoFactorProviders) {
        if (step?.provider === REMEMBERED) await api.storage.set(REMEMBER, null);
        throw new VaultError('second-step');
      }
      // The password is checked first: anything else said with a code is about the code.
      if (second?.code && !/password is incorrect/i.test(error.message)) throw new VaultError('second-wrong');
      // Vaultwarden answers 400 for a wrong password; say nothing more about the account.
      throw new VaultError('integrity');
    }
    if (session.TwoFactorToken) await api.storage.set(REMEMBER, { email, token: session.TwoFactorToken });
    const opened = await unlocking.open({ key: session.Key, privateKey: session.PrivateKey });
    unlockedSince(start);
    keys = opened;
    proof = { kdf, key: session.Key };
    refreshToken = session.refresh_token;
    try {
      return await load();
    } catch (error) {
      lock();
      throw error;
    }
  }

  const reload = async () => load();

  /** The sign-in hash of a typed master password, once it has proved to be the right one. */
  async function confirm(password) {
    if (!keys || !proof) throw new VaultError('locked');
    const checking = await unlockWith(password, email, proof.kdf);
    await checking.open({ key: proof.key });      // 'integrity' for any other password
    return checking.hash;
  }

  /** The server's copy of an item and one of its files, with the key the file is under. */
  async function fileOf(item, attachment) {
    const outer = await itemKey(item.raw, keys);
    if (!attachment.key) throw new VaultError('unsupported', 'a file in an old format');
    return symmetricKey(await decryptBytes(attachment.key, outer));
  }

  const shared = sharing({
    call: (fn) => withSession(fn), keys: () => { if (!keys) throw new VaultError('locked'); return keys; },
    userId: () => userId, profile: () => profile, service, reload: () => load(),
  });

  return {
    sample: false,
    shared: {
      ...shared,
      /** Deletes a shared vault and everything in it, after the master password. */
      destroy: async (organizationId, masterPassword) => shared.destroy(organizationId, await confirm(masterPassword)),
    },
    async status() {
      const me = await service('GET', '/me');
      email = me.email;
      creator = !!me.creator;
      address = me.address ?? me.email;
      const apps = me.apps || '';                       // where the Bitwarden apps connect
      if (me.state === 'ready') return { state: keys ? 'open' : 'locked', email, apps };
      return { state: me.state, email, apps };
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
      const saved = await withSession((v) => {
        if (item.id) return v.updateItem(item.id, body);
        return item.organizationId ? v.createSharedItem(body, item.collectionIds ?? []) : v.createItem(body);
      });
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

    /** Adds what an export held, in one request. Folders of the same name are reused. */
    async importItems(items) {
      const names = importFolders(items);
      const existing = new Map(data.folders.filter((f) => !f.unreadable).map((f) => [f.name, f.id]));
      const folders = await Promise.all(names.map(async (name) => ({
        ...(existing.has(name) ? { id: existing.get(name) } : {}), ...(await encryptFolder(name, keys.userKey)),
      })));
      const ciphers = [];
      const folderRelationships = [];
      const tooLong = [];
      for (const item of items) {
        const body = await encryptItem({ ...item, id: undefined, folderId: null, organizationId: null }, keys, userId);
        if ((body.notes?.length ?? 0) > MAX_ENCRYPTED_NOTE) { tooLong.push(item.name); continue; }
        if (item.folder) folderRelationships.push({ key: ciphers.length, value: names.indexOf(item.folder) });
        ciphers.push(body);
      }
      if (ciphers.length) await withSession((v) => v.importAll({ ciphers, folders, folderRelationships }));
      return { ...(await reload()), added: ciphers.length, tooLong };
    },

    /** The protected export's text, after the master password has been typed again. */
    async exportAll(masterPassword, filePassword) {
      await confirm(masterPassword);
      const { data: plain, left } = toBitwarden(await load());
      return { text: await protect(plain, filePassword), count: plain.items.length, left };
    },

    async attach(item, { name, bytes }) {
      if (bytes.length > MAX_ATTACHMENT_BYTES) throw new VaultError('too-large');
      const outer = await itemKey(item.raw, keys);
      const own = random(64);
      const wrapped = await encryptBytes(own, outer);
      const content = await encryptFile(bytes, await symmetricKey(own));
      const fileName = await encryptText(name, outer);
      const made = await withSession((v) => v.newAttachment(item.id, { fileName, key: wrapped, fileSize: content.length, adminRequest: false }));
      try {
        await withSession((v) => v.uploadAttachment(item.id, made.attachmentId, content));
      } catch (error) {
        // Don't leave a name without a file behind.
        await withSession((v) => v.deleteAttachment(item.id, made.attachmentId)).catch(() => {});
        throw error;
      }
      return reload();
    },
    async removeAttachment(item, attachmentId) {
      await withSession((v) => v.deleteAttachment(item.id, attachmentId));
      return reload();
    },
    async download(item, attachment) {
      const key = await fileOf(item, attachment);
      return decryptFile(await withSession((v) => v.downloadAttachment(item.id, attachment.id)), key);
    },

    /** For an item that asks for the master password again: 'integrity' for any other. */
    async checkMaster(password) { await confirm(password); },

    /** What the Account screen shows. */
    async account() {
      const providers = await withSession((v) => v.twoStep());
      return {
        email, address, iterations: proof.kdf.iterations,
        twoStep: (providers.data ?? []).some((p) => p.type === AUTHENTICATOR && p.enabled),
      };
    },

    /** A new master password, more rounds, or both. The vault locks: every session ends. */
    async changePassword(current, next, iterations) {
      await confirm(current);
      const made = await rewrap(current, email, proof.kdf, proof.key, { newPassword: next || current, newKdf: { type: 0, iterations } });
      await withSession((v) => v.changeKdf({
        masterPasswordHash: made.hash,
        authenticationData: { salt: made.salt, kdf: made.kdf, masterPasswordAuthenticationHash: made.newHash },
        unlockData: { salt: made.salt, kdf: made.kdf, masterKeyWrappedUserKey: made.key },
      }));
      lock();
    },

    /** Puts the vault under the konbi address of today. The vault locks. */
    async changeAddress(current) {
      await confirm(current);
      const newEmail = address;
      const made = await rewrap(current, email, proof.kdf, proof.key, { newEmail });
      await withSession((v) => v.emailToken({ masterPasswordHash: made.hash, newEmail }));
      await withSession((v) => v.changeEmail({ masterPasswordHash: made.hash, newEmail, newMasterPasswordHash: made.newHash, key: made.key, token: '0' }));
      lock();
      email = newEmail;
    },

    /** The key to give an authenticator app, before it is turned on. */
    async prepareTwoStep(masterPassword) {
      const hash = await confirm(masterPassword);
      const answer = await withSession((v) => v.authenticator(hash));
      return { key: answer.authenticator.key, token: answer.userVerificationToken, hash };
    },
    /** Turns two-step sign-in on once a code shows the app has the key; returns the recovery code. */
    async enableTwoStep({ key, token, hash }, code) {
      try {
        await withSession((v) => v.enableAuthenticator({ key, token: code.replace(/\s+/g, ''), userVerificationToken: token }));
      } catch (error) {
        if (error.status === 400) throw new VaultError('second-wrong');
        throw error;
      }
      return (await withSession((v) => v.recoveryCode(hash))).code;
    },
    async disableTwoStep(masterPassword) {
      const hash = await confirm(masterPassword);
      const answer = await withSession((v) => v.authenticator(hash));
      await withSession((v) => v.disableAuthenticator({ key: answer.authenticator.key, userVerificationToken: answer.userVerificationToken }));
      await api.storage.set(REMEMBER, null);
    },
    async recoveryCode(masterPassword) {
      const hash = await confirm(masterPassword);
      return (await withSession((v) => v.recoveryCode(hash))).code;
    },

    /** Deletes the whole vault, for good. */
    async destroy(masterPassword) {
      const hash = await confirm(masterPassword);
      await withSession((v) => v.deleteAccount(hash));
      await api.storage.set(REMEMBER, null);
      lock();
    },
  };
}
