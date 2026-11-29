// Items and folders, between Vaultwarden's encrypted form and plain objects.
//
// An edit starts from the item as the server holds it (`raw`) and replaces only what this
// plugin edits, so that what other clients keep there (passkeys, password history,
// per-item keys) survives.
import { random, toBase64, utf8 } from '../crypto/bytes.js';
import { VaultError } from '../crypto/errors.js';
import { decryptBytes, decryptText, encryptBytes, encryptText, symmetricKey } from '../crypto/symmetric.js';

export const TYPES = Object.freeze({ login: 1, note: 2, card: 3, identity: 4 });
const SECTION = { 1: 'login', 3: 'card', 4: 'identity' };

export const SECTION_FIELDS = Object.freeze({
  login: ['username', 'password', 'totp'],
  card: ['cardholderName', 'brand', 'number', 'expMonth', 'expYear', 'code'],
  identity: ['title', 'firstName', 'middleName', 'lastName', 'username', 'company', 'email', 'phone', 'address1', 'address2',
    'address3', 'city', 'state', 'postalCode', 'country', 'ssn', 'passportNumber', 'licenseNumber'],
});

const HISTORY = 5;

/** The key an item's fields are encrypted with: its own, else its vault's. */
export async function itemKey(raw, keys) {
  const vault = raw.organizationId ? keys.organisations?.[raw.organizationId] : keys.userKey;
  if (!vault) throw new VaultError('integrity', 'no key for this item');
  return raw.key ? symmetricKey(await decryptBytes(raw.key, vault)) : vault;
}

/**
 * A readable item, or one marked `unreadable` with the reason: it is listed and never
 * overwritten.
 */
export async function decryptItem(raw, keys) {
  const base = {
    id: raw.id, type: raw.type, folderId: raw.folderId ?? null, organizationId: raw.organizationId ?? null,
    favorite: !!raw.favorite, revisionDate: raw.revisionDate, deletedDate: raw.deletedDate ?? null, collectionIds: raw.collectionIds ?? [],
    editable: raw.edit !== false && Object.values(TYPES).includes(raw.type), reprompt: raw.reprompt ?? 0, raw,
  };
  try {
    const key = await itemKey(raw, keys);
    const open = async (value) => (value === null || value === undefined || value === '' ? '' : decryptText(value, key));
    const item = { ...base, name: await open(raw.name), notes: await open(raw.notes), unreadable: null };
    item.fields = await Promise.all((raw.fields ?? []).map(async (f) => ({
      type: f.type, name: await open(f.name), value: await open(f.value), linkedId: f.linkedId ?? null,
    })));
    // A history entry or a file that doesn't open doesn't hide the item.
    item.history = (await Promise.all((raw.passwordHistory ?? []).map(async (h) => {
      try { return { password: await open(h.password), lastUsedDate: h.lastUsedDate }; } catch { return null; }
    }))).filter(Boolean);
    item.attachments = await Promise.all((raw.attachments ?? []).map(async (a) => {
      const file = { id: a.id, size: Number(a.size) || 0, key: a.key ?? null };
      try { return { ...file, name: await open(a.fileName), unreadable: false }; } catch { return { ...file, name: '', unreadable: true }; }
    }));
    const section = SECTION[raw.type];
    if (section) {
      const from = raw[section] ?? {};
      const out = {};
      for (const field of SECTION_FIELDS[section]) out[field] = await open(from[field]);
      if (section === 'login') {
        out.uris = await Promise.all((from.uris ?? []).map(async (u) => ({ uri: await open(u.uri), match: u.match ?? null })));
      }
      item[section] = out;
    }
    return item;
  } catch (error) {
    return { ...base, name: '', notes: '', fields: [], history: [], attachments: [], editable: false, unreadable: error.code ?? 'format' };
  }
}

const SEALED = /^2\.[A-Za-z0-9+/=]+\|[A-Za-z0-9+/=]+\|[A-Za-z0-9+/=]+$/;
const CARRIED = ['name', 'notes', 'fields', 'login', 'card', 'identity', 'secureNote', 'passwordHistory', 'attachments'];

/**
 * An item's server copy with every encrypted value moved from one key to another, including
 * what this plugin doesn't show (passkeys, other clients' additions). Used when an item
 * changes vaults.
 */
export async function reseal(raw, from, to) {
  const walk = async (value) => {
    if (typeof value === 'string') return SEALED.test(value) ? encryptBytes(await decryptBytes(value, from), to) : value;
    if (Array.isArray(value)) return Promise.all(value.map(walk));
    if (value && typeof value === 'object') {
      return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await walk(v)])));
    }
    return value;
  };
  const out = { ...raw };
  for (const part of CARRIED) if (raw[part] !== undefined && raw[part] !== null) out[part] = await walk(raw[part]);
  return out;
}

async function checksum(uri) {
  return toBase64(await crypto.subtle.digest('SHA-256', utf8(uri)));
}

/**
 * The body to create or change an item. `item.raw` is the server's copy when changing;
 * `userId` is the account's id, which Vaultwarden requires.
 */
export async function encryptItem(item, keys, userId, now = new Date()) {
  const raw = item.raw ?? {};
  if (!Object.values(TYPES).includes(item.type)) throw new VaultError('unsupported', `item type ${item.type}`);
  if (item.unreadable) throw new VaultError('unsupported', 'an unreadable item is never overwritten');
  // An item changes vaults only through reseal (lib/shared.js), never through an edit.
  if (item.id && (raw.organizationId ?? null) !== (item.organizationId ?? null)) throw new VaultError('unsupported', 'an edit never moves an item');
  const key = await itemKey({ ...raw, organizationId: item.organizationId ?? null }, keys);
  const seal = async (value) => (value ? encryptText(value, key) : null);
  const body = {
    type: item.type, encryptedFor: userId, organizationId: item.organizationId ?? null, folderId: item.folderId ?? null,
    favorite: !!item.favorite, key: raw.key ?? null, reprompt: raw.reprompt ?? item.reprompt ?? 0, name: await seal(item.name), notes: await seal(item.notes),
    fields: await Promise.all((item.fields ?? []).map(async (f) => ({
      type: f.type, name: await seal(f.name), value: await seal(f.value), linkedId: f.linkedId ?? null,
    }))),
    // A new item may bring its history with it (an import).
    passwordHistory: raw.passwordHistory ?? (!item.id && item.history?.length
      ? await Promise.all(item.history.slice(0, HISTORY).map(async (h) => ({ password: await seal(h.password), lastUsedDate: h.lastUsedDate || now.toISOString() })))
      : null),
    lastKnownRevisionDate: raw.revisionDate ?? null,
  };
  if (item.type === TYPES.note) body.secureNote = raw.secureNote ?? { type: 0 };
  const section = SECTION[item.type];
  if (!section) return body;
  const values = item[section] ?? {};
  const out = { ...(raw[section] ?? {}) };
  for (const field of SECTION_FIELDS[section]) out[field] = await seal(values[field]);
  if (section === 'login') {
    delete out.uri;   // the single address of old clients; `uris` holds them all
    out.uris = await Promise.all((values.uris ?? []).filter((u) => u.uri).map(async (u) => ({
      uri: await seal(u.uri), match: u.match ?? null, uriChecksum: await seal(await checksum(u.uri)),
    })));
    const before = raw.login?.password;
    if (before) {
      const old = await decryptText(before, key);
      if (old !== (values.password ?? '')) {
        out.passwordRevisionDate = now.toISOString();
        body.passwordHistory = [{ password: before, lastUsedDate: now.toISOString() }, ...(raw.passwordHistory ?? [])].slice(0, HISTORY);
      }
    }
  }
  body[section] = out;
  return body;
}

export async function decryptFolder(raw, userKey) {
  try {
    return { id: raw.id, name: await decryptText(raw.name, userKey), unreadable: null };
  } catch (error) {
    return { id: raw.id, name: '', unreadable: error.code ?? 'format' };
  }
}

export const encryptFolder = async (name, userKey) => ({ name: await encryptText(name, userKey) });

/** A random identifier for this browser, which Vaultwarden asks for. Not a secret. */
export const newDeviceId = () => {
  const b = random(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
