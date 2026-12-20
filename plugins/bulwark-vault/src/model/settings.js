// A person's choices: how long the vault stays open without use, and what the generator
// proposes. Nothing secret.
import { DEFAULTS, LENGTH, SEPARATORS, WORD_COUNT } from './password.js';

export const LOCK_MINUTES = Object.freeze([1, 5, 15, 30, 60]);
export const DEFAULT_SETTINGS = Object.freeze({ lockMinutes: 15, generator: DEFAULTS });

const whole = (value, { min, max }, fallback) => (Number.isInteger(value) && value >= min && value <= max ? value : fallback);
const flag = (value, fallback) => (typeof value === 'boolean' ? value : fallback);

/** Whatever was stored, as valid settings: anything odd falls back to the default. */
export function cleanSettings(raw) {
  const g = raw?.generator ?? {};
  return {
    lockMinutes: LOCK_MINUTES.includes(raw?.lockMinutes) ? raw.lockMinutes : DEFAULT_SETTINGS.lockMinutes,
    generator: {
      mode: g.mode === 'words' ? 'words' : 'characters',
      length: whole(g.length, LENGTH, DEFAULTS.length),
      upper: flag(g.upper, true), lower: flag(g.lower, true), digits: flag(g.digits, true), symbols: flag(g.symbols, true),
      words: whole(g.words, WORD_COUNT, DEFAULTS.words),
      separator: SEPARATORS.includes(g.separator) ? g.separator : DEFAULTS.separator,
      capitalize: flag(g.capitalize, true), number: flag(g.number, true),
    },
  };
}
