// The password generator and the master password's rules.
import { random } from '../crypto/bytes.js';
import { WORDS } from './words.js';

export const SETS = Object.freeze({
  upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ', lower: 'abcdefghijkmnopqrstuvwxyz', digits: '23456789', symbols: '!@#$%^&*-_=+?',
});   // without the look-alikes I, O, l, 0 and 1
export const DEFAULTS = Object.freeze({
  mode: 'characters', length: 20, upper: true, lower: true, digits: true, symbols: true,
  words: 5, separator: '-', capitalize: true, number: true,
});
export const LENGTH = Object.freeze({ min: 8, max: 128 });
export const WORD_COUNT = Object.freeze({ min: 3, max: 10 });
export const SEPARATORS = Object.freeze(['-', ' ', '.', '_']);
export const MASTER_MINIMUM = 12;

/** A whole number below `n` (at most 65536), every one as likely (rejection sampling). */
function below(n) {
  const limit = 65536 - (65536 % n);
  for (;;) {
    const [high, low] = random(2);
    const value = (high << 8) | low;
    if (value < limit) return value % n;
  }
}

/** Words of the EFF list, and if asked a digit after one of them. */
export function passphrase(options = DEFAULTS) {
  const count = Math.min(WORD_COUNT.max, Math.max(WORD_COUNT.min, Math.trunc(options.words) || DEFAULTS.words));
  const words = Array.from({ length: count }, () => WORDS[below(WORDS.length)]);
  const shaped = options.capitalize ? words.map((w) => w[0].toUpperCase() + w.slice(1)) : words;
  if (options.number) shaped[below(count)] += String(below(10));
  return shaped.join(SEPARATORS.includes(options.separator) ? options.separator : DEFAULTS.separator);
}

/** A password or a passphrase, as the options say. */
export const suggest = (options = DEFAULTS) => (options.mode === 'words' ? passphrase(options) : generate(options));

/** A password with at least one character of every chosen set. */
export function generate(options = DEFAULTS) {
  const chosen = Object.keys(SETS).filter((k) => options[k]).map((k) => SETS[k]);
  if (!chosen.length) chosen.push(SETS.lower);
  const length = Math.min(LENGTH.max, Math.max(LENGTH.min, Math.trunc(options.length) || DEFAULTS.length));
  const all = chosen.join('');
  const out = chosen.map((set) => set[below(set.length)]);
  while (out.length < length) out.push(all[below(all.length)]);
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = below(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join('');
}

/**
 * A rough indication, 0 to 4, from length and variety. It is a hint on screen, not a
 * measure of safety: it knows no dictionary.
 */
export function strength(password) {
  const value = String(password ?? '');
  if (!value) return 0;
  const distinct = new Set(value).size;
  const kinds = [/\p{Ll}/u, /\p{Lu}/u, /\p{Nd}/u, /[^\p{L}\p{Nd}]/u].filter((r) => r.test(value)).length;
  const words = value.trim().split(/[\s-]+/).filter((w) => w.length > 2).length;
  let score = (value.length >= 8) + (value.length >= MASTER_MINIMUM) + (value.length >= 16) + (kinds >= 3 || words >= 4);
  if (distinct < 6) score = Math.min(score, 1);
  return Math.max(1, Math.min(4, score));
}

/** Why a master password can't be used, or null. */
export function masterProblem(password, again, email) {
  if (password.length < MASTER_MINIMUM) return 'short';
  if (new Set(password).size < 6) return 'repetitive';
  const address = String(email ?? '').trim().toLowerCase();
  const lower = password.toLowerCase();
  if (address && (lower === address || lower === address.split('@')[0])) return 'address';
  if (again !== undefined && password !== again) return 'different';
  return null;
}
