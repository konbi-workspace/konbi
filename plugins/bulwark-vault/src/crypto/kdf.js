// From the master password to the keys (SPEC 7). The master password and the master key
// never leave this module's callers: only the sign-in hash goes to the server.
import { concat, toBase64, utf8 } from './bytes.js';
import { VaultError } from './errors.js';
import { symmetricKey } from './symmetric.js';

export const PBKDF2 = 0;
export const ARGON2ID = 1;

/** What a new account is given. */
export const DEFAULT_KDF = Object.freeze({ type: PBKDF2, iterations: 600000 });

// Weaker settings are refused: a tampered server could otherwise ask for a hash that is
// cheap to guess. The Argon2id floor is OWASP's smallest recommended memory.
export const MINIMUM = Object.freeze({
  [PBKDF2]: { iterations: 600000 },
  [ARGON2ID]: { iterations: 2, memory: 19, parallelism: 1 },
});

export const normalizeEmail = (email) => String(email).trim().toLowerCase();

/** More would only freeze the browser: a server could ask for it to stop someone unlocking. */
const MOST_ROUNDS = 10_000_000;

export function checkKdf(kdf) {
  const floor = MINIMUM[kdf?.type];
  if (!floor) throw new VaultError('unsupported', `key derivation ${kdf?.type}`);
  if (kdf.type === PBKDF2 && kdf.iterations > MOST_ROUNDS) throw new VaultError('unsupported', 'too many rounds');
  for (const [name, least] of Object.entries(floor)) {
    if (!Number.isInteger(kdf[name]) || kdf[name] < least) throw new VaultError('weak-kdf', `${name} below ${least}`);
  }
}

async function pbkdf2(secret, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

/**
 * The 32-byte master key. `argon2id({password, salt, iterations, memoryKiB, parallelism})`
 * is needed only for accounts that use it.
 */
export async function masterKey(password, email, kdf, argon2id) {
  checkKdf(kdf);
  const secret = utf8(password.normalize('NFC'));
  const salt = utf8(normalizeEmail(email));
  if (kdf.type === PBKDF2) return pbkdf2(secret, salt, kdf.iterations);
  if (!argon2id) throw new VaultError('argon2');
  return argon2id({
    password: secret, salt: new Uint8Array(await crypto.subtle.digest('SHA-256', salt)),
    iterations: kdf.iterations, memoryKiB: kdf.memory * 1024, parallelism: kdf.parallelism,
  });
}

/** What the server is sent to sign in: one more round, salted with the password. */
export async function signInHash(key, password) {
  return toBase64(await pbkdf2(key, utf8(password.normalize('NFC')), 1));
}

// HKDF-Expand alone (RFC 5869), one block: WebCrypto's HKDF always extracts first.
export async function expand(key, info) {
  const hmac = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', hmac, concat(utf8(info), new Uint8Array([1]))));
}

/** The key that protects the account key. */
export async function stretch(key) {
  return symmetricKey(concat(await expand(key, 'enc'), await expand(key, 'mac')));
}
