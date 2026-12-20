// An export in Bitwarden's password-protected JSON, which Bitwarden's clients import too
// (SPEC 9, M3). The file's key comes from a password chosen for it, with the same slow
// derivation as a master password. Attachments are not part of it.
import { random, toBase64 } from '../crypto/bytes.js';
import { DEFAULT_KDF, PBKDF2, checkKdf, stretch } from '../crypto/kdf.js';
import { VaultError } from '../crypto/errors.js';
import { decryptText, encryptText } from '../crypto/symmetric.js';
import { SECTION_FIELDS, TYPES, newDeviceId } from './items.js';

const orNull = (value) => (value === '' || value === undefined ? null : value);

/** The person's own items outside the Trash, as Bitwarden writes them unencrypted. */
export function toBitwarden({ items, folders }) {
  const mine = items.filter((i) => !i.deletedDate && !i.organizationId);
  const readable = mine.filter((i) => !i.unreadable && Object.values(TYPES).includes(i.type));
  const out = {
    encrypted: false,
    folders: folders.filter((f) => !f.unreadable).map((f) => ({ id: f.id, name: f.name })),
    items: readable.map((i) => {
      const entry = {
        id: i.id, organizationId: null, folderId: i.folderId ?? null, type: i.type, reprompt: i.reprompt ?? 0, name: i.name,
        notes: orNull(i.notes), favorite: !!i.favorite,
        fields: (i.fields ?? []).map((f) => ({ name: orNull(f.name), value: orNull(f.value), type: f.type, linkedId: f.linkedId ?? null })),
        passwordHistory: (i.history ?? []).map((h) => ({ password: h.password, lastUsedDate: h.lastUsedDate })),
        collectionIds: null, revisionDate: i.revisionDate,
      };
      if (i.type === TYPES.note) entry.secureNote = { type: 0 };
      const name = i.login ? 'login' : i.card ? 'card' : i.identity ? 'identity' : null;
      if (name) entry[name] = Object.fromEntries(SECTION_FIELDS[name].map((f) => [f, orNull(i[name][f])]));
      if (i.login) entry.login.uris = (i.login.uris ?? []).map((u) => ({ uri: u.uri, match: u.match ?? null }));
      return entry;
    }),
  };
  return { data: out, left: mine.length - readable.length };
}

async function exportKey(password, salt, kdf, argon2id) {
  checkKdf(kdf);
  if (kdf.type !== PBKDF2 && !argon2id) throw new VaultError('argon2');
  const secret = new TextEncoder().encode(password.normalize('NFC'));
  let material;
  if (kdf.type === PBKDF2) {
    const base = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveBits']);
    material = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: kdf.iterations }, base, 256));
  } else {
    material = await argon2id({
      password: secret, salt: new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt))),
      iterations: kdf.iterations, memoryKiB: kdf.memory * 1024, parallelism: kdf.parallelism,
    });
  }
  const key = await stretch(material);
  material.fill(0);
  return key;
}

export async function protect(data, password, { kdf = DEFAULT_KDF, argon2id } = {}) {
  const salt = toBase64(random(16));
  const key = await exportKey(password, salt, kdf, argon2id);
  return JSON.stringify({
    encrypted: true, passwordProtected: true, salt, kdfType: kdf.type, kdfIterations: kdf.iterations,
    ...(kdf.type === PBKDF2 ? {} : { kdfMemory: kdf.memory, kdfParallelism: kdf.parallelism }),
    encKeyValidation_DO_NOT_EDIT: await encryptText(newDeviceId(), key),
    data: await encryptText(JSON.stringify(data), key),
  }, null, 2);
}

/** The unencrypted form of a protected export; 'integrity' for a wrong password. */
export async function unprotect(file, password, { argon2id } = {}) {
  // A file asking for a cheap derivation is only weaker for its owner: it is read, as long
  // as the numbers are sane.
  const kdf = { type: file.kdfType, iterations: file.kdfIterations, memory: file.kdfMemory, parallelism: file.kdfParallelism };
  if (kdf.type === PBKDF2 && (!Number.isInteger(kdf.iterations) || kdf.iterations > 5_000_000)) throw new VaultError('format', 'unusable settings');
  const key = await exportKey(password, String(file.salt), kdf, argon2id);
  await decryptText(file.encKeyValidation_DO_NOT_EDIT, key);
  return JSON.parse(await decryptText(file.data, key));
}
