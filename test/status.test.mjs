// The status bar in Photos (SPEC F18). The bar's own tests are shared.
import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { toUsage } from '../src/lib/usage.js';
import { PhotosStatus } from '../src/ui/status-bar.js';

describe('the space from Immich', () => {
  it('is what the account holds and may hold', () => {
    expect(toUsage({ quotaUsageInBytes: 5, quotaSizeInBytes: 10 })).toEqual({ used: 5, quota: 10 });
    expect(toUsage({ quotaUsageInBytes: 5, quotaSizeInBytes: null })).toEqual({ used: 5, quota: 0 });
    expect(toUsage({})).toBe(null);
  });
});

describe('the bar', () => {
  const { locales } = JSON.parse(readFileSync('manifest.json', 'utf8'));
  const table = { ...locales.en };
  const api = { i18n: { t: (k, v = {}) => (table[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => v[n]), addTranslations: (l, s) => { if (l === 'en') Object.assign(table, s); }, getLocale: () => 'en' } };
  const show = (listed) => renderToStaticMarkup(h(PhotosStatus, { api, listed }));
  it('says how many are listed or selected', () => {
    expect(show({ count: 1 })).toContain('1 item<');
    expect(show({ count: 3, picked: true })).toContain('3 selected');
  });
  it('counts the library on its left', () => {
    expect(renderToStaticMarkup(h(PhotosStatus, { api, stats: { images: 4, videos: 2 }, listed: null }))).toContain('Photos: 4, videos: 2');
  });
  it('has the library\'s text in every language', () => {
    for (const l of Object.values(locales)) expect(l['status.library']).toContain('{videos}');
  });
});
