// An account's keys: made once when the vault is created, opened at each unlock (SPEC 7).
import { random } from './bytes.js';
import { DEFAULT_KDF, masterKey, normalizeEmail, signInHash, stretch } from './kdf.js';
import { decryptWith, generatePair, importPrivateKey, publicFrom } from './rsa.js';
import { decryptBytes, encryptBytes, symmetricKey } from './symmetric.js';

/** The derivation settings as Vaultwarden writes them. */
export const kdfFields = (kdf) => ({
  kdf: kdf.type, kdfIterations: kdf.iterations, kdfMemory: kdf.memory ?? null, kdfParallelism: kdf.parallelism ?? null,
});

/** The derivation settings from a prelogin or sign-in answer (either spelling). */
export function kdfFrom(answer) {
  const read = (...names) => names.map((n) => answer?.[n]).find((v) => v !== undefined && v !== null) ?? undefined;
  return {
    type: read('kdf', 'Kdf'), iterations: read('kdfIterations', 'KdfIterations'),
    memory: read('kdfMemory', 'KdfMemory'), parallelism: read('kdfParallelism', 'KdfParallelism'),
  };
}

/**
 * Everything a new account needs. `registration` is the body Vaultwarden may keep: the
 * sign-in hash and keys that are only readable with the master password.
 */
export async function newAccount(password, email, { kdf = DEFAULT_KDF, argon2id } = {}) {
  const address = normalizeEmail(email);
  const master = await masterKey(password, address, kdf, argon2id);
  const wrapper = await stretch(master);
  const accountKey = random(64);
  const protectedKey = await encryptBytes(accountKey, wrapper);
  const userKey = await symmetricKey(accountKey);   // wipes accountKey
  const pair = await generatePair();
  const encryptedPrivateKey = await encryptBytes(pair.privateKey, userKey);
  pair.privateKey.fill(0);
  const hash = await signInHash(master, password);
  master.fill(0);
  return {
    registration: {
      email: address,
      masterPasswordAuthentication: { kdf: kdfFields(kdf), salt: address, masterPasswordAuthenticationHash: hash },
      masterPasswordUnlock: { kdf: kdfFields(kdf), salt: address, masterKeyWrappedUserKey: protectedKey },
      userAsymmetricKeys: { publicKey: pair.publicKey, encryptedPrivateKey },
    },
    userKey,
  };
}

/**
 * The first half of unlocking: the hash to sign in with, and `open(answer)` which turns the
 * sign-in answer into the account's keys. The master key lives only inside this closure,
 * and `open` wipes it.
 */
export async function unlockWith(password, email, kdf, { argon2id } = {}) {
  const master = await masterKey(password, email, kdf, argon2id);
  const hash = await signInHash(master, password);
  return {
    hash,
    async open({ key, privateKey }) {
      try {
        const userKey = await symmetricKey(await decryptBytes(key, await stretch(master)));
        if (!privateKey) return { userKey, privateKey: null, publicKey: null };
        const pkcs8 = await decryptBytes(privateKey, userKey);
        const publicKey = await publicFrom(pkcs8);
        return { userKey, privateKey: await importPrivateKey(pkcs8), publicKey };      // clears pkcs8
      } finally {
        master.fill(0);
      }
    },
  };
}

/** The keys of the shared vaults listed in a sync answer: { organisation id: key }. */
export async function organisationKeys(privateKey, organisations = []) {
  const out = {};
  for (const org of organisations) {
    if (org.key) out[org.id] = await symmetricKey(await decryptWith(privateKey, org.key));
  }
  return out;
}
