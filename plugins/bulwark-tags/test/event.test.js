import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { setApi } from '../src/lib/host.js';
import { hooks } from '../src/index.js';
import { EventDetailTags, EventFormTags } from '../src/ui/event-tags.js';

function host() {
  const store = new Map();
  const api = {
    i18n: { t: (k) => k }, toast: { error: vi.fn() },
    storage: { get: async (k) => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); }, remove: async (k) => { store.delete(k); } },
    proxy: { accounts: async () => [{ credentialId: 'service', connected: true, origin: 'http://service' }], fetch: async () => ({ status: 200, body: JSON.stringify({ tags: [{ id: '0123456789ab', name: 'Projet', color: '#16a34a' }] }) }) },
    calendar: { updateEvent: vi.fn(async () => {}) },
  };
  setApi(api);
  return api;
}
afterEach(cleanup);

describe('tags inside an event', () => {
  it('applies at once in the details', async () => {
    const api = host();
    render(h(EventDetailTags, { event: { id: 'e1', uid: 'u1', keywords: [] } }));
    fireEvent.click(await screen.findByRole('button', { pressed: false, name: 'Projet' }));
    await screen.findByRole('button', { pressed: true, name: 'Projet' });
    expect(api.calendar.updateEvent).toHaveBeenCalledWith('e1', { keywords: { 'tag-0123456789ab': true } });
  });
  it('goes with the save from the form, once, and only for that event', async () => {
    const api = host();
    render(h(EventFormTags, { event: { id: '', uid: '', keywords: [] } }));
    fireEvent.click(await screen.findByRole('button', { name: 'Projet' }));
    await screen.findByRole('button', { pressed: true, name: 'Projet' });
    expect(api.calendar.updateEvent).not.toHaveBeenCalled();
    expect(await hooks.onCalendarEventFormSave({}, { uid: 'new-uid' })).toEqual({ keywords: { 'tag-0123456789ab': true } });
    expect(await hooks.onCalendarEventFormSave({}, { uid: 'new-uid' })).toBeUndefined();
  });
});
