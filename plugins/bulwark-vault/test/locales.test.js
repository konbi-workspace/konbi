// Every language says everything, with the same blanks to fill in.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const { locales } = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
const blanks = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join();

describe('the languages', () => {
  for (const language of ['fr', 'de']) {
    it(`${language} has every English string, with the same blanks`, () => {
      expect(Object.keys(locales[language] ?? {}).sort()).toEqual(Object.keys(locales.en).sort());
      for (const [key, text] of Object.entries(locales.en)) expect([key, blanks(locales[language][key])]).toEqual([key, blanks(text)]);
    });
  }
});
