// Home's Administration section: the pages given to the webmail, and a person's line.
import { describe, expect, it } from 'vitest';
import { adminPages } from '../src/index.js';
import { factorLine } from '../src/ui/second-factors.js';

const t = (k, v = {}) => k + (Object.keys(v).length ? ' ' + JSON.stringify(v) : '');
const api = { i18n: { t, getLocale: () => 'en' } };

describe('Administration', () => {
  it('lists the second factors, then the two servers\' own pages: no console link', () => {
    expect(adminPages(t).map((p) => [p.id, p.admin, p.link])).toEqual([['users', true, undefined], ['second-factor', true, undefined], ['mail-server', true, undefined], ['file-server', true, undefined]]);
  });
  it('says what each person has', () => {
    expect(factorLine(api, { app: null, keys: 0 })).toBe('mfa.none');
    expect(factorLine(api, { app: { since: '2026-12-02T08:05:29Z', lastUsed: null }, keys: 2 })).toBe('mfa.app {"since":"Dec 2, 2026"} · mfa.keys {"count":2}');
  });
});
