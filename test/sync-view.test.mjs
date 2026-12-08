// @vitest-environment jsdom
// The Sync page (SPEC F33): the four steps to add a device, the address a device needs,
// and what it says while it looks for one.
import { afterEach, describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { setApi } from '../src/lib/host.js';
import { SyncView } from '../src/ui/sync-view.js';
import manifest from '../manifest.json' with { type: 'json' };

afterEach(cleanup);
const ID = 'FZEEDGJ-RHF4YKZ-NK3O2VH-32EFARN-JL7JFAL-3XDNUZ5-TN6Q7BT-DJJN3A3';
const base = { id: ID, address: 'tcp://mail.example.org:22000', max_devices: 5, max_folders: 10, devices: [], folders: [], offers: [], looking: false, looked_for: null, candidates: [] };

function page(state, locale = 'en') {
  const texts = manifest.locales[locale];
  const api = fakeApi({ handlers: {
    'proxy.accounts': async () => [{ credentialId: 'projects', connected: true, origin: 'https://k.example.org' }],
    'proxy.fetch': async () => ({ status: 200, ok: true, headers: {}, body: JSON.stringify(state) }),
  } });
  const t = (key, vars = {}) => String(texts[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k]);
  api.i18n = { ...(api.i18n || {}), t, getLocale: () => locale };
  setApi(api);
  return render(h(SyncView, { api, lead: null, reloadKey: 0, onChanged: () => {} }));
}

describe('the Sync page', () => {
  it('guides in four steps, with the server\'s ID and address to copy', async () => {
    page(base);
    await waitFor(() => expect(screen.getByTestId('sync-step-4')).toBeTruthy());
    for (const n of [1, 2, 3, 4]) expect(screen.getByTestId(`sync-step-${n}`)).toBeTruthy();
    const values = [...document.querySelectorAll('input')].map((i) => i.value);
    expect(values).toContain(ID);
    expect(values).toContain('tcp://mail.example.org:22000');
    expect(screen.getByTestId('sync-look')).toBeTruthy();
    expect(document.body.textContent).toContain('Advanced');                 // the address goes in the Advanced tab
  });

  it('says nothing has arrived while it looks, and for how long', async () => {
    page({ ...base, looking: true, looked_for: 200 });
    await waitFor(() => expect(screen.getByTestId('sync-nothing')).toBeTruthy());
    expect(screen.getByTestId('sync-nothing').textContent).toMatch(/3 minutes/);
    expect(screen.queryByTestId('sync-look')).toBeNull();
  });

  it('shows the device that arrived, with Add', async () => {
    page({ ...base, looking: true, looked_for: 30, candidates: [{ id: `ABCDEFG-${ID.slice(8)}`, name: 'Laptop' }] });
    await waitFor(() => expect(screen.getByTestId('sync-accept')).toBeTruthy());
    expect(screen.queryByTestId('sync-nothing')).toBeNull();
    expect(document.body.textContent).toContain('ABCDEFG');
  });

  it('says it is beta', async () => {
    page(base);
    await waitFor(() => expect(screen.getByTestId('sync-step-1')).toBeTruthy());
    expect(document.body.textContent).toMatch(/beta/i);
    expect(document.body.textContent).toContain('Sync is in beta');
  });

  it('is in French too', async () => {
    page(base, 'fr');
    await waitFor(() => expect(screen.getByTestId('sync-step-2')).toBeTruthy());
    expect(document.body.textContent).toContain('Avancé');
  });
});
