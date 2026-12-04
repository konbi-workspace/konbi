import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { formatSize } from '../src/lib/format.js';

const { locales } = JSON.parse(readFileSync('manifest.json', 'utf8'));
const placeholders = (text) => (text.match(/\{\w+\}/g) || []).sort();

describe('translations', () => {
  for (const language of Object.keys(locales).filter((l) => l !== 'en')) {
    it(`${language} has every English text, with the same placeholders`, () => {
      expect(Object.keys(locales[language]).sort()).toEqual(Object.keys(locales.en).sort());
      for (const [key, text] of Object.entries(locales.en)) {
        expect(locales[language][key], key).toBeTruthy();
        expect(placeholders(locales[language][key]), key).toEqual(placeholders(text));
      }
    });
  }
});

describe('sizes', () => {
  it('uses octets in French', () => {
    expect(formatSize(1536 * 1024, 'fr-FR')).toBe('1,5 Mo');
    expect(formatSize(1536 * 1024, 'en')).toBe('1.5 MB');
  });
});
