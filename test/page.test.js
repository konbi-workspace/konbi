import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { setApi } from '../src/lib/host.js';
import { TagsPage } from '../src/ui/page.js';

const tags = [{ id: '0123456789ab', name: 'Projet', color: '#16a34a', group: null }, { id: 'ba9876543210', name: 'Client', color: '#dc2626', group: null }];

function host() {
  const api = {
    i18n: { t: (k) => k, locale: 'fr' }, toast: { error: vi.fn() },
    proxy: {
      accounts: async () => [{ credentialId: 'service', connected: true, origin: 'http://service' }],
      fetch: async (_c, url) => ({ status: 200, body: JSON.stringify(url.includes('/items') ? { items: url.endsWith('0123456789ab') ? [{ path: '/Docs/a.pdf', name: 'a.pdf', dir: false }] : [] } : { tags }) }),
    },
    email: { search: async (q) => (q.hasKeyword.endsWith('0123456789ab') ? [{ id: 'm1', subject: 'Devis', from: [{ name: 'Alice', email: 'a@x' }], receivedAt: '2026-12-10T10:00:00Z' }] : []) },
    calendar: { getEvents: async () => [] },
    ui: { openPage: vi.fn(async () => true), openAppPage: vi.fn(), openEmail: vi.fn(), openCalendar: vi.fn() },
  };
  setApi(api);
  return api;
}
afterEach(cleanup);

describe('the Tags app', () => {
  it('lists a tag\'s things app by app, and opens them there', async () => {
    const api = host();
    render(h(TagsPage, {}));
    fireEvent.click(await screen.findByRole('button', { name: 'a.pdf' }));
    fireEvent.click(screen.getByRole('button', { name: 'Devis' }));
    expect(api.ui.openAppPage).toHaveBeenCalledWith('drive', 'files', '~view/Docs/a.pdf');
    expect(api.ui.openEmail).toHaveBeenCalledWith({ id: 'm1', accountId: undefined });
    expect(screen.queryByTestId('of-events')).toBeNull();
  });
  it('gives each tag its address, and follows it', async () => {
    const api = host();
    const { rerender } = render(h(TagsPage, {}));
    fireEvent.click(await screen.findByRole('button', { name: /Client/ }));
    expect(api.ui.openPage).toHaveBeenCalledWith('tags', 'tag/ba9876543210', undefined);
    await screen.findByText('panel.nothing');
    rerender(h(TagsPage, { path: 'tag/0123456789ab' }));
    expect(screen.getByTestId('title').textContent).toBe('Projet');
  });
});

describe('Mail\'s own labels', () => {
  it('lists the mails of a label named as the tag, and offers the other tags in Mail', async () => {
    const api = host();
    const added = [];
    api.keywords = { list: async () => [{ id: 'abc', label: 'projet', color: 'red' }], add: async (d) => { added.push(...d); }, update: async () => {} };
    api.email.search = async (q) => (q.hasKeyword === '$label:abc' ? [{ id: 'm7', subject: 'Depuis Mail', from: [], receivedAt: '2026-12-11T10:00:00Z' }] : []);
    render(h(TagsPage, {}));
    await screen.findByRole('button', { name: 'Depuis Mail' });
    expect(added.map((d) => d.label)).toEqual(['Client']);
  });
});

describe('chat messages and photos', () => {
  it('lists those of the tag and opens them in their app, and makes the tags in Photos', async () => {
    const api = host();
    const calls = [];
    api.proxy.accounts = async () => ['service', 'chat', 'immich'].map((id) => ({ credentialId: id, connected: true, origin: `http://${id}` }));
    const answer = api.proxy.fetch;
    api.proxy.fetch = async (c, url, o) => {
      calls.push([c, o.method, url, o.body]);
      if (c === 'chat') return { status: 200, body: JSON.stringify({ messages: [{ id: 'E1', text: 'voir #projet', who: 'Ada', room: 'général', path: 'r/R1/m/E1', at: '2026-12-12T10:00:00Z' }] }) };
      if (c !== 'immich') return answer(c, url, o);
      if (url.endsWith('/thumbnail')) return { status: 404 };
      if (url.endsWith('/tags')) return { status: 200, body: JSON.stringify([{ id: 'T1', value: 'Projet' }]) };
      return { status: 200, body: JSON.stringify({ assets: { items: [{ id: 'A1', originalFileName: 'plage.jpg' }] } }) };
    };
    render(h(TagsPage, {}));
    fireEvent.click(await screen.findByRole('button', { name: 'voir #projet' }));
    fireEvent.click(screen.getByRole('button', { name: 'plage.jpg' }));
    expect(api.ui.openAppPage).toHaveBeenCalledWith('chat', 'chat', 'r/R1/m/E1');
    expect(api.ui.openAppPage).toHaveBeenCalledWith('photos', 'photos', 'tags/T1');
    expect(calls.find(([c, method]) => c === 'immich' && method === 'PUT')[3]).toBe(JSON.stringify({ tags: ['Projet', 'Client'] }));
  });
});
