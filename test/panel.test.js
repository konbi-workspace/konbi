import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { setApi } from '../src/lib/host.js';
import { keywordOf, setOnMail } from '../src/lib/mail.js';
import { driveTarget, TagsPanel } from '../src/ui/panel.js';

const tag = { id: '0123456789ab', name: 'Projet', color: '#16a34a', group: null };

function host({ open = null } = {}) {
  const calls = [];
  const api = {
    calls,
    i18n: { t: (k) => k }, toast: { error: vi.fn() },
    storage: { get: async () => open, set: async () => {}, remove: async () => {} },
    proxy: {
      accounts: async () => [{ credentialId: 'service', connected: true, origin: 'http://service' }],
      fetch: async (_c, url) => ({ status: 200, body: JSON.stringify(url.includes('/items') ? { items: [{ path: '/Docs/a.pdf', name: 'a.pdf', dir: false }] } : { tags: [tag] }) }),
    },
    email: {
      get: async () => ({ keywords: [] }),
      search: async (q) => { calls.push(['search', q.hasKeyword]); return [{ id: 'm1', subject: 'Devis' }]; },
      setKeyword: async (...a) => { calls.push(['set', ...a]); },
      removeKeyword: async (...a) => { calls.push(['remove', ...a]); },
    },
    keywords: { add: async (d) => { calls.push(['label', d[0]]); } },
    ui: { openAppPage: (...a) => { calls.push(['page', ...a]); }, openEmail: (m) => { calls.push(['mail', m.id]); } },
  };
  setApi(api);
  return api;
}
afterEach(cleanup);

describe('the tags panel', () => {
  it('unfolds a tag to its files and mails, and opens them in their app', async () => {
    const api = host();
    render(h(TagsPanel, {}));
    fireEvent.click(await screen.findByRole('button', { name: /Projet/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'a.pdf' }));
    fireEvent.click(screen.getByRole('button', { name: 'Devis' }));
    expect(api.calls).toContainEqual(['page', 'drive', 'files', '~view/Docs/a.pdf']);
    expect(api.calls).toContainEqual(['mail', 'm1']);
    expect(api.calls).toContainEqual(['search', '$label:tag-0123456789ab']);
  });
  it('tags the open mail in Mail, with a label of the tag\'s name and colour, and only there', async () => {
    const api = host({ open: { id: 'm9', subject: 'Bonjour' } });
    render(h(TagsPanel, {}));
    await screen.findByText('Bonjour');
    fireEvent.click(screen.getByRole('button', { pressed: false, name: 'Projet' }));
    await vi.waitFor(() => expect(api.calls).toContainEqual(['set', 'm9', keywordOf(tag), undefined]));
    expect(api.calls).toContainEqual(['label', { id: 'tag-0123456789ab', label: 'Projet', color: 'green' }]);
    cleanup();
    render(h(TagsPanel, { view: 'calendar' }));
    await screen.findByRole('button', { name: /Projet/ });
    expect(screen.queryByText('Bonjour')).toBeNull();
  });
  it('takes a tag off without making a label', async () => {
    const api = host();
    await setOnMail(api, 'm1', tag, false);
    expect(api.calls).toEqual([['remove', 'm1', keywordOf(tag), undefined]]);
  });
  it('opens a folder as a folder, and has every word in every language', () => {
    expect(driveTarget({ path: '/Docs', dir: true })).toBe('Docs');
    const { locales } = JSON.parse(readFileSync('manifest.json', 'utf8'));
    for (const l of Object.values(locales)) expect(Object.keys(l)).toEqual(Object.keys(locales.en));
  });
});
