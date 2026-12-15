// One-time codes (RFC 6238), computed in the browser from the key stored in a login:
// either the base32 key alone or an "otpauth://totp/…" address.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const HASHES = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' };

export function base32(value) {
  const clean = String(value).toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  if (!clean) return null;
  let bits = 0;
  let buffer = 0;
  const out = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) return null;
    buffer = ((buffer << 5) | index) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return out.length ? new Uint8Array(out) : null;
}

/** { secret, digits, period, hash } or null when this isn't a key we can compute. */
export function parseTotp(value) {
  let text = String(value ?? '').trim();
  let digits = 6;
  let period = 30;
  let hash = 'SHA-1';
  if (/^otpauth:/i.test(text)) {
    let url;
    try { url = new URL(text); } catch { return null; }
    if (url.host.toLowerCase() !== 'totp') return null;
    text = url.searchParams.get('secret') ?? '';
    digits = Number(url.searchParams.get('digits') ?? 6);
    period = Number(url.searchParams.get('period') ?? 30);
    hash = HASHES[(url.searchParams.get('algorithm') ?? 'SHA1').toUpperCase().replace('-', '')];
  }
  const secret = base32(text);
  if (!secret || !hash || !Number.isInteger(digits) || digits < 6 || digits > 8 || !Number.isInteger(period) || period < 5 || period > 300) return null;
  return { secret, digits, period, hash };
}

/** The code for a moment, and how many seconds it still lasts. */
export async function code({ secret, digits, period, hash }, now = Date.now()) {
  const seconds = Math.floor(now / 1000);
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(Math.floor(seconds / period)));
  const key = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter.buffer));
  const at = mac[mac.length - 1] & 0x0f;
  const number = new DataView(mac.buffer).getUint32(at) & 0x7fffffff;
  return { code: String(number % 10 ** digits).padStart(digits, '0'), remaining: period - (seconds % period), period };
}
