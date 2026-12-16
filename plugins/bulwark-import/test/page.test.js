import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { View } from '../src/ui/page.js';
import { errorText, importService } from '../src/lib/service.js';
import { days, percent } from '../src/lib/format.js';

const { locales } = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
const api = (lang, missing = []) => ({
  i18n: {
    locale: lang,
    t: (key, values = {}) => {
      const s = locales[lang][key];
      if (s === undefined) { missing.push(key); return key; }
      return s.replace(/\{(\w+)\}/g, (_, k) => values[k]);
    },
  },
});
const job = { address: 'someone@gmail.com', messages: 25868, bytes: 6.2e9, doneMessages: 3772, doneBytes: 6.3e8, folder: 'Sent', reason: null, until: null };
const states = [
  null,
  { ...job, state: 'queued' }, { ...job, state: 'running' },
  ...['daily limit', 'disk full', 'no answer from Gmail', 'interrupted', 'server'].map((reason) => ({ ...job, state: 'paused', reason, until: 1797500000 })),
  ...['sign-in refused', 'keeps failing', 'expired'].map((reason) => ({ ...job, state: 'attention', reason })),
  { ...job, state: 'done' }, { ...job, state: 'cancelled' },
];

describe('the page', () => {
  for (const lang of ['fr', 'en', 'de', 'es']) {
    it(`renders every state in ${lang}, with every text`, () => {
      const missing = [];
      for (const s of states) {
        const html = renderToStaticMarkup(h(View, { api: api(lang, missing), svc: {}, job: s, onJob() {} }));
        expect(html).toContain('<h2');
        expect(html).not.toMatch(/\{\w+\}|undefined|NaN/);
      }
      expect(missing).toEqual([]);
    });
  }
  it('has the same keys in every language', () => {
    for (const lang of ['fr', 'de', 'es']) expect(Object.keys(locales[lang]).sort()).toEqual(Object.keys(locales.en).sort());
  });
  it('asks for a password only when the import needs one', () => {
    const html = (s) => renderToStaticMarkup(h(View, { api: api('en'), svc: {}, job: s, onJob() {} }));
    expect(html({ ...job, state: 'running' })).not.toContain('type="password"');
    expect(html({ ...job, state: 'attention', reason: 'expired' })).toContain('type="password"');
    expect(html(null)).toContain('type="password"');
  });
});

describe('numbers', () => {
  it('counts days and percents', () => {
    expect([days(1e8), days(2.3e9), days(8.4e9)]).toEqual([1, 1, 4]);
    expect([percent(0, 0), percent(5, 10), percent(12, 10)]).toEqual([0, 50, 100]);
  });
});

describe('the service client', () => {
  const calls = [];
  const host = (status, body) => ({
    i18n: { locale: 'fr' },
    proxy: {
      accounts: async () => [{ credentialId: 'service', connected: true, origin: 'http://import-service:8000' }],
      fetch: async (credential, url, options) => { calls.push([options.method, url, options.body]); return { status, body: JSON.stringify(body) }; },
    },
  });
  it('calls the service as specified', async () => {
    calls.length = 0;
    const svc = await importService(host(200, { import: null }));
    await svc.get(); await svc.check('a@b.fr', 'p'); await svc.start('a@b.fr', 'p'); await svc.resume('q'); await svc.cancel();
    expect(calls.map(([m, u]) => `${m} ${u.replace('http://import-service:8000', '')}`)).toEqual(['GET /import?lang=fr', 'POST /check', 'POST /import', 'POST /import/password', 'DELETE /import']);
  });
  it('turns a refusal into a sentence', async () => {
    const svc = await importService(host(409, { error: 'sign-in refused' }));
    const e = await svc.check('a@b.fr', 'p').catch((x) => x);
    expect(errorText(api('fr').i18n.t, e)).toContain('Gmail a refusé');
    expect(errorText(api('fr').i18n.t, new Error('boom'))).toContain('pas marché');
  });
  it('says so when there is no service', async () => {
    expect(await importService({ proxy: { accounts: async () => [] } })).toBeNull();
  });
});
