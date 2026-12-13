import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { setApi } from '../src/lib/host.js';
import { TagsPage } from '../src/ui/page.js';

afterEach(cleanup);

describe('Feed in the Tags app', () => {
  it('lists Feed’s tags apart, their articles, and opens one there', async () => {
    const api = {
      i18n: { t: (k) => k, locale: 'fr' }, toast: { error: vi.fn() },
      proxy: {
        accounts: async () => [{ credentialId: 'service', connected: true, origin: 'http://service' }, { credentialId: 'news', connected: true, origin: 'http://news' }],
        fetch: async (credential, url) => ({ status: 200, body: JSON.stringify(credential !== 'news' ? (url.includes('/items') ? { items: [] } : { tags: [] })
          : { tags: [{ name: 'Tech' }], top: [], items: url.includes('?tag=Tech') ? [{ url: 'https://a.test/x', title: 'Une puce', source: 'Le Site', at: 1797000000 }] : [] }) }),
      },
      email: { search: async () => [] }, calendar: { getEvents: async () => [] },
      ui: { openPage: vi.fn(async () => true), openAppPage: vi.fn() },
    };
    setApi(api);
    render(h(TagsPage, {}));
    fireEvent.click(await screen.findByRole('button', { name: 'Une puce' }));
    expect(api.ui.openAppPage).toHaveBeenCalledWith('news', 'news', 'tag/Tech/read/aHR0cHM6Ly9hLnRlc3QveA');
    expect(screen.queryByRole('button', { name: /panel.edit/ })).toBeNull();
  });
});
