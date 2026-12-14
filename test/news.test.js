import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { setApi } from '../src/lib/host.js';
import { TagsPage } from '../src/ui/page.js';

afterEach(cleanup);

describe('Feed in the Tags app', () => {
  it('no longer lists Feed’s own tags', async () => {
    const api = {
      i18n: { t: (k) => k, locale: 'fr' }, toast: { error: vi.fn() },
      proxy: {
        accounts: async () => [{ credentialId: 'service', connected: true, origin: 'http://service' }, { credentialId: 'news', connected: true, origin: 'http://news' }],
        fetch: async (credential, url) => ({ status: 200, body: JSON.stringify(credential !== 'news' ? (url.includes('/items') ? { items: [] } : { tags: [] })
          : { tags: [{ name: 'Tech' }], top: [], items: [] }) }),
      },
      email: { search: async () => [] }, calendar: { getEvents: async () => [] },
      ui: { openPage: vi.fn(async () => true), openAppPage: vi.fn() },
    };
    setApi(api);
    render(h(TagsPage, {}));
    expect(await screen.findByText('panel.none')).toBeTruthy();
    expect(screen.queryByText('Tech')).toBeNull();
    expect(screen.queryByText('page.feed')).toBeNull();
  });
});
