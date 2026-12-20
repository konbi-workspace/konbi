// The fingerprint phrase of an account's public key: five words two people compare before
// one gives the other the key of a shared vault. As Bitwarden's clients compute it.
import { fromBase64, utf8 } from './bytes.js';
import { expand } from './kdf.js';
import { WORDS } from '../model/words.js';

const COUNT = 5;      // at least 64 bits of the hash

export async function fingerprint(userId, publicKey) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', fromBase64(publicKey)));
  const bytes = await expand(digest, userId);
  let number = bytes.reduce((n, b) => (n << 8n) | BigInt(b), 0n);
  const size = BigInt(WORDS.length);
  const words = [];
  for (let i = 0; i < COUNT; i += 1) {
    words.push(WORDS[Number(number % size)]);
    number /= size;
  }
  return words.join('-');
}
