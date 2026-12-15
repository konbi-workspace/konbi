// "Encrypted strings" of type 2: "2.iv|ciphertext|mac", AES-256-CBC then HMAC-SHA256 over
// iv and ciphertext (SPEC 7). A key is 64 bytes: 32 to encrypt, 32 to authenticate.
import { concat, fromBase64, random, text, toBase64, utf8 } from './bytes.js';
import { VaultError } from './errors.js';

const TYPE = '2';

/**
 * A usable key from 64 raw bytes. The WebCrypto keys can't be exported again, and the
 * raw bytes given here are wiped.
 */
export async function symmetricKey(raw) {
  if (raw.length !== 64) throw new VaultError('format', 'a key is 64 bytes');
  const enc = await crypto.subtle.importKey('raw', raw.slice(0, 32), 'AES-CBC', false, ['encrypt', 'decrypt']);
  const mac = await crypto.subtle.importKey('raw', raw.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  raw.fill(0);
  return Object.freeze({ enc, mac });
}

/** The parts of a type-2 string, or an error saying why it isn't one. */
export function parse(value) {
  if (typeof value !== 'string') throw new VaultError('format', 'not an encrypted string');
  const dot = value.indexOf('.');
  const type = value.slice(0, dot);
  if (dot < 1 || !/^\d+$/.test(type)) throw new VaultError('format', 'not an encrypted string');
  if (type !== TYPE) throw new VaultError('unsupported', `encryption type ${type}`);
  const parts = value.slice(dot + 1).split('|');
  if (parts.length !== 3) throw new VaultError('format', 'wrong number of parts');
  let iv, data, mac;
  try {
    [iv, data, mac] = parts.map(fromBase64);
  } catch {
    throw new VaultError('format', 'not base64');
  }
  if (iv.length !== 16 || mac.length !== 32 || !data.length || data.length % 16) throw new VaultError('format', 'wrong sizes');
  return { iv, data, mac };
}

export async function encryptBytes(bytes, key) {
  const iv = random(16);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key.enc, bytes));
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key.mac, concat(iv, data)));
  return `${TYPE}.${toBase64(iv)}|${toBase64(data)}|${toBase64(mac)}`;
}

/** Nothing is decrypted before the authentication code has been verified. */
export async function decryptBytes(value, key) {
  const { iv, data, mac } = parse(value);
  if (!(await crypto.subtle.verify('HMAC', key.mac, mac, concat(iv, data)))) throw new VaultError('integrity');
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key.enc, data));
  } catch {
    throw new VaultError('integrity');
  }
}

export const encryptText = (value, key) => encryptBytes(utf8(value), key);

export async function decryptText(value, key) {
  const bytes = await decryptBytes(value, key);
  try {
    return text(bytes);
  } catch {
    throw new VaultError('format', 'not text');
  }
}
