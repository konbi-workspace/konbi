// Shared vaults of the open vault: creating one, adding and confirming people, collections,
// and moving items in (SPEC 9, M4). Keys of shared vaults never leave this browser except
// encrypted to a member's public key.
import { random } from '../crypto/bytes.js';
import { VaultError } from '../crypto/errors.js';
import { fingerprint } from '../crypto/fingerprint.js';
import { decryptWith, encryptTo, generatePair } from '../crypto/rsa.js';
import { decryptBytes, decryptText, encryptBytes, encryptText, symmetricKey } from '../crypto/symmetric.js';
import { reseal } from '../model/items.js';
import { ADMIN, MEMBER, OWNER, accessList } from '../model/shared.js';

/**
 * `core` is the session: { call(fn), keys(), userId(), profile(), service(method, path), reload() }.
 */
export function sharing(core) {
  const call = (fn) => core.call(fn);
  const keyOf = (organizationId) => {
    const key = core.keys().organisations[organizationId];
    if (!key) throw new VaultError('integrity', 'no key for this shared vault');
    return key;
  };
  /** The shared vault's key, encrypted to someone's public key: only an unlocked member can. */
  async function keyFor(organizationId, publicKey) {
    const mine = core.profile().organizations.find((o) => o.id === organizationId);
    if (!mine) throw new VaultError('integrity', 'no key for this shared vault');
    const raw = await decryptWith(core.keys().privateKey, mine.key);
    try { return await encryptTo(publicKey, raw); } finally { raw.fill(0); }
  }

  const named = async (organizationId, name) => ({ name: await encryptText(name, keyOf(organizationId)), externalId: null });

  return {
    /** The person's own phrase, to say aloud to whoever confirms them. */
    myFingerprint: async () => fingerprint(core.userId(), core.keys().publicKey),
    /** Someone's public key as the server gives it, with the phrase that vouches for it. */
    async fingerprintOf(userId) {
      const { publicKey } = await call((v) => v.publicKey(userId));
      return { publicKey, phrase: await fingerprint(userId, publicKey) };
    },

    /** konbi's people who have a vault, and those who had one and left. */
    people: async () => (await core.service('GET', '/people')).people,

    async create(name, collectionName) {
      const raw = random(64);
      const forMe = await encryptTo(core.keys().publicKey, raw);
      const key = await symmetricKey(raw);
      const pair = await generatePair();
      const encryptedPrivateKey = await encryptBytes(pair.privateKey, key);
      pair.privateKey.fill(0);
      await call(async (v) => v.createOrganisation({
        name, billingEmail: core.profile().email, planType: 0, key: forMe,
        keys: { publicKey: pair.publicKey, encryptedPrivateKey },
        collectionName: await encryptText(collectionName, key),
      }));
      return core.reload();
    },
    async destroy(organizationId, hash) {
      await call((v) => v.deleteOrganisation(organizationId, hash));
      return core.reload();
    },

    async members(organizationId) {
      return (await call((v) => v.members(organizationId))).data;
    },
    /** Adds a konbi person: an owner, or with roles for collections. They then wait to be confirmed. */
    async invite(organizationId, email, { owner = false, roles = {} } = {}) {
      await call((v) => v.invite(organizationId, {
        emails: [email], type: owner ? OWNER : MEMBER, collections: owner ? [] : accessList(roles), groups: [], permissions: {},
      }));
      return core.reload();
    },
    /** `publicKey` is the one whose phrase was compared: it is not asked for again. */
    async confirm(organizationId, member, publicKey) {
      if (!publicKey) throw new VaultError('integrity', 'no phrase was compared');
      const key = await keyFor(organizationId, publicKey);
      await call((v) => v.confirm(organizationId, member.id, key));
      return core.reload();
    },
    async setAccess(organizationId, member, { owner = false, roles = {} } = {}) {
      const type = owner ? (member.type === ADMIN ? ADMIN : OWNER) : MEMBER;
      await call((v) => v.editMember(organizationId, member.id, { type, collections: owner ? [] : accessList(roles), groups: [], permissions: {} }));
      return core.reload();
    },
    async removeMember(organizationId, memberId) {
      await call((v) => v.removeMember(organizationId, memberId));
      return core.reload();
    },

    async saveCollection(organizationId, name, id) {
      const body = await named(organizationId, name);
      if (!id) await call((v) => v.createCollection(organizationId, { ...body, users: [], groups: [] }));
      else {
        // The server replaces who has access with what is sent: send what it holds.
        const all = (await call((v) => v.collectionDetails(organizationId))).data;
        const now = all.find((c) => c.id === id);
        if (!now) throw new VaultError('format', 'no such collection');
        await call((v) => v.updateCollection(organizationId, id, { ...body, externalId: now.externalId ?? null, users: now.users ?? [], groups: now.groups ?? [] }));
      }
      return core.reload();
    },
    async removeCollection(organizationId, id) {
      await call((v) => v.deleteCollection(organizationId, id));
      return core.reload();
    },

    /** Moves a personal item into a shared vault: everything on it is encrypted for it. */
    async move(item, organizationId, collectionIds) {
      if (item.organizationId || item.unreadable) throw new VaultError('unsupported', 'only a readable personal item moves');
      const body = await moved(item, core.keys().userKey, keyOf(organizationId), organizationId, core.userId());
      await call((v) => v.shareItem(item.id, { cipher: body, collectionIds }));
      return core.reload();
    },
    async setCollections(item, collectionIds) {
      await call((v) => v.itemCollections(item.id, { collectionIds }));
      return core.reload();
    },
  };

  async function moved(item, from, to, organizationId, userId) {
    const raw = item.raw;
    let source = raw;
    let key = raw.key ?? null;
    const attachments2 = {};
    if (raw.key) {
      // The item has a key of its own: only that key changes hands.
      key = await encryptBytes(await decryptBytes(raw.key, from), to);
    } else {
      source = await reseal(raw, from, to);
      for (const a of source.attachments ?? []) attachments2[a.id] = { fileName: a.fileName, key: a.key };
    }
    return {
      type: raw.type, encryptedFor: userId, organizationId, folderId: item.folderId ?? null, favorite: !!item.favorite, key,
      reprompt: raw.reprompt ?? 0, name: source.name, notes: source.notes ?? null, fields: source.fields ?? null,
      login: source.login ?? undefined, card: source.card ?? undefined, identity: source.identity ?? undefined, secureNote: source.secureNote ?? undefined,
      passwordHistory: source.passwordHistory ?? null, ...(Object.keys(attachments2).length ? { attachments2 } : {}),
      lastKnownRevisionDate: raw.revisionDate ?? null,
    };
  }
}

/** The names of the shared vaults' collections, decrypted. */
export async function decryptCollections(collections, organisations) {
  return Promise.all((collections ?? []).map(async (c) => {
    const base = { id: c.id, organizationId: c.organizationId, readOnly: !!c.readOnly, manage: !!c.manage };
    try { return { ...base, name: await decryptText(c.name, organisations[c.organizationId]), unreadable: false }; } catch { return { ...base, name: '', unreadable: true }; }
  }));
}
