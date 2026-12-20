// The account's RSA key pair, which receives shared vaults' keys (SPEC 7). Type 4 strings:
// "4.<base64>", RSA-2048 OAEP with SHA-1, as the Bitwarden clients write them.
import { fromBase64, toBase64 } from './bytes.js';
import { VaultError } from './errors.js';

const OAEP = { name: 'RSA-OAEP', hash: 'SHA-1' };
const TYPE = '4.';

/** A new pair: the public key as base64 (SPKI), the private one as bytes (PKCS#8) to wrap. */
export async function generatePair() {
  const pair = await crypto.subtle.generateKey(
    { ...OAEP, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt']);
  return {
    publicKey: toBase64(await crypto.subtle.exportKey('spki', pair.publicKey)),
    privateKey: new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey)),
  };
}

/**
 * The public key belonging to a private one (PKCS#8 bytes), as base64 (SPKI): one's own
 * public key is never taken from the server, which could answer with another.
 */
export async function publicFrom(bytes) {
  try {
    const whole = await crypto.subtle.importKey('pkcs8', bytes, OAEP, true, ['decrypt']);
    const { kty, n, e } = await crypto.subtle.exportKey('jwk', whole);
    const half = await crypto.subtle.importKey('jwk', { kty, n, e, ext: true }, OAEP, true, ['encrypt']);
    return toBase64(await crypto.subtle.exportKey('spki', half));
  } catch {
    throw new VaultError('format', 'not a private key');
  }
}

export async function importPrivateKey(bytes) {
  try {
    return await crypto.subtle.importKey('pkcs8', bytes, OAEP, false, ['decrypt']);
  } catch {
    throw new VaultError('format', 'not a private key');
  } finally {
    bytes.fill(0);
  }
}

export async function encryptTo(publicKey, bytes) {
  const key = await crypto.subtle.importKey('spki', fromBase64(publicKey), OAEP, false, ['encrypt']);
  return TYPE + toBase64(await crypto.subtle.encrypt(OAEP, key, bytes));
}

export async function decryptWith(privateKey, value) {
  if (typeof value !== 'string' || !/^\d+\./.test(value)) throw new VaultError('format', 'not an encrypted string');
  if (!value.startsWith(TYPE)) throw new VaultError('unsupported', `encryption type ${value.split('.')[0]}`);
  try {
    // Anything after a "|" belongs to the signed variants, which aren't type 4.
    return new Uint8Array(await crypto.subtle.decrypt(OAEP, privateKey, fromBase64(value.slice(TYPE.length))));
  } catch {
    throw new VaultError('integrity');
  }
}
