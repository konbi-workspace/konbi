import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { tr } from '../src/lib/i18n.js';
import fr from '../src/lib/i18n/fr.js';
import de from '../src/lib/i18n/de.js';

const sources = ['src/ui', 'src/lib'].flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.js')).map((f) => readFileSync(`${d}/${f}`, 'utf8')));
const used = sources.flatMap((s) => [...s.matchAll(/\btr\('((?:[^'\\\n]|\\.)*)'/g)].map((m) => m[1].replace(/\\(.)/g, (a, c) => (c === 'n' ? '\n' : c))));
const holes = (s) => (s.match(/\{\d\}/g) ?? []).sort().join();

describe('languages', () => {
  afterEach(() => { delete globalThis.__PLUGIN_LOCALE__; });
  it('has every text in French and German, with the same places for values', () => {
    expect(used.length).toBeGreaterThan(900);
    for (const table of [fr, de]) {
      expect(used.filter((k) => !Object.hasOwn(table, k))).toEqual([]);
      expect(Object.keys(table).filter((k) => holes(k) !== holes(table[k]))).toEqual([]);
    }
  });
  it('speaks the webmail’s language, English otherwise', () => {
    expect(tr('Send')).toBe('Send');
    globalThis.__PLUGIN_LOCALE__ = 'fr-FR';
    expect(tr('Send')).toBe('Envoyer');
    expect(tr('Leave #{0}?', 'général')).toBe('Quitter #général ?');
    globalThis.__PLUGIN_LOCALE__ = 'de';
    expect(tr('Send')).toBe('Senden');
    globalThis.__PLUGIN_LOCALE__ = 'es';
    expect(tr('Send')).toBe('Send');
  });
});
