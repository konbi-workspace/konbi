// Home's Administration section: the pages given to the webmail, and a person's line.
import { describe, expect, it } from 'vitest';
import { adminPages } from '../src/index.js';
import { factorLine } from '../src/ui/second-factors.js';

const t = (k, v = {}) => k + (Object.keys(v).length ? ' ' + JSON.stringify(v) : '');
const api = { i18n: { t, getLocale: () => 'en' } };

describe('Administration', () => {
  it('lists the second factors, then each console with its link', () => {
    const pages = adminPages(t, [{ id: 'stalwart', url: 'https://stalwart.example.com/' }, { id: 'other', url: 'https://x.example.com' }]);
    expect(pages.map((p) => [p.id, p.admin, p.link])).toEqual([['second-factor', true, undefined], ['stalwart', true, 'https://stalwart.example.com/']]);
  });
  it('says what each person has', () => {
    expect(factorLine(api, { app: null, keys: 0 })).toBe('mfa.none');
    expect(factorLine(api, { app: { since: '2026-12-02T08:05:29Z', lastUsed: null }, keys: 2 })).toBe('mfa.app {"since":"Dec 2, 2026"} · mfa.keys {"count":2}');
  });
});
