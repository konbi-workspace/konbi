// An attachment's content, in the Bitwarden form: one byte 2, then IV (16), authentication
// code (32) and the AES-256-CBC ciphertext (SPEC 7). Its key is the attachment's own.
import { concat, random } from './bytes.js';
import { VaultError } from './errors.js';

const TYPE = 2;
const HEAD = 1 + 16 + 32;

export async function encryptFile(bytes, key) {
  const iv = random(16);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, key.enc, bytes));
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key.mac, concat(iv, data)));
  const out = new Uint8Array(HEAD + data.length);
  out[0] = TYPE;
  out.set(iv, 1);
  out.set(mac, 17);
  out.set(data, HEAD);
  return out;
}

/** Nothing is decrypted before the authentication code has been verified. */
export async function decryptFile(bytes, key) {
  if (bytes.length < HEAD + 16 || (bytes.length - HEAD) % 16) throw new VaultError('format', 'not an encrypted file');
  if (bytes[0] !== TYPE) throw new VaultError('unsupported', `encryption type ${bytes[0]}`);
  const iv = bytes.subarray(1, 17);
  const mac = bytes.subarray(17, HEAD);
  const data = bytes.subarray(HEAD);
  if (!(await crypto.subtle.verify('HMAC', key.mac, mac, concat(iv, data)))) throw new VaultError('integrity');
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key.enc, data));
  } catch {
    throw new VaultError('integrity');
  }
}
