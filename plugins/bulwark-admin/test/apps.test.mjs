// @vitest-environment jsdom
// Settings > Apps: the list with a fake service.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { AppsView } from '../src/ui/apps.js';

const locales = JSON.parse(readFileSync('manifest.json', 'utf8')).locales;
const en = locales.en;
const t = (key, values = {}) => (en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => values[k]);
const api = { i18n: { t, getLocale: () => 'en' }, toast: { success: vi.fn(), error: vi.fn() } };
afterEach(cleanup);

describe('Apps', () => {
  it('lists the apps and turns one off', async () => {
    const svc = { apps: vi.fn(async () => [{ id: 'weather', name: 'Weather', version: '1', enabled: true, locked: false }, { id: 'admin', name: 'Users & groups', version: '1', enabled: true, locked: true }]), setApp: vi.fn(async () => ({})) };
    render(h(AppsView, { api, svc }));
    await screen.findByText('Weather');
    expect(screen.getByText('Always on')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Weather for the team' }));
    await waitFor(() => expect(svc.setApp).toHaveBeenCalledWith('weather', false));
    await waitFor(() => expect(api.toast.success).toHaveBeenCalledWith('Weather is off for the team.'));
  });
  it('has every text in French too', () => {
    expect(Object.keys(en).filter((k) => (k.startsWith('apps.') || k === 'nav.apps' || k === 'err.locked') && !(k in locales.fr))).toEqual([]);
  });
});
