import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { setApi } from '../src/lib/host.js';
import { CalendarTagsPage } from '../src/ui/calendar-page.js';

const tags = [{ id: '0123456789ab', name: 'Projet', color: '#16a34a' }, { id: 'ba9876543210', name: 'Client', color: '#dc2626' }];
afterEach(cleanup);

describe('Tags in Calendar', () => {
  it('lists the tags and shows the events of the pressed one', async () => {
    const getEvents = vi.fn(async (q) => (q.keyword === 'tag-0123456789ab' ? [{ id: 'e1', title: 'Réunion', start: '2026-12-20T10:00:00' }] : []));
    const api = {
      i18n: { t: (k) => k, locale: 'fr' },
      proxy: { accounts: async () => [{ credentialId: 'service', connected: true, origin: 'http://service' }], fetch: async () => ({ status: 200, body: JSON.stringify({ tags }) }) },
      calendar: { getEvents }, ui: { openCalendar: vi.fn() },
    };
    setApi(api);
    render(h(CalendarTagsPage));
    const chips = await screen.findAllByTestId('cal-tag');
    expect(chips).toHaveLength(2);
    fireEvent.click(chips[0]);
    const ev = await screen.findByTestId('cal-event');
    expect(ev.textContent).toContain('Réunion');
    fireEvent.click(ev);
    expect(api.ui.openCalendar).toHaveBeenCalledWith({ view: 'day', date: '2026-12-20' });
    fireEvent.click(chips[1]);
    await waitFor(() => expect(screen.getByTestId('cal-none')).toBeTruthy());
  });
});
