// @vitest-environment jsdom
import { createElement as h, act } from 'react';
import { createRoot } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { backupsClient } from '../src/lib/backups.js';
import { localTime, utcTime } from '../src/lib/format.js';
import { setApi } from '../src/lib/host.js';
import { activate, slots } from '../src/index.js';
import { BackupsPage } from '../src/ui/backups-page.js';

const account = { credentialId: 'service', connected: true, origin: 'http://backup-service:8000/' };
const host = (answer, accounts = [account]) => ({
  i18n: { locale: 'en', t: (k) => k },
  ui: { setPages: vi.fn(), downloadFile: vi.fn() },
  proxy: { accounts: async () => accounts, fetch: vi.fn(async (_c, url) => ({ status: 200, body: JSON.stringify(answer(url)) })) },
});

describe('the Backups app', () => {
  it('gives no Administration tile to someone who is not an administrator', async () => {
    const api = host(() => ({}));
    api.proxy.fetch.mockImplementation(async () => ({ status: 403, body: '{"error":"administrators only"}' }));
    await activate(api);
    expect(api.ui.setPages).not.toHaveBeenCalled();
  });

  it('gives an administrator the tile for the whole server', async () => {
    const api = host(() => ({ key: 'ssh-ed25519 AAAA' }));
    await activate(api);
    expect(api.ui.setPages.mock.calls[0][0].map((p) => [p.id, p.admin])).toEqual([['server', true]]);
    expect(Object.keys(slots)).toEqual(['settings-page', 'app-page']);
  });

  it('keeps paths and ids in the address', async () => {
    const api = host(() => ({ files: [] }));
    await backupsClient(api).files('abc', '/export/a b&c');
    expect(api.proxy.fetch.mock.calls[0][1]).toBe('http://backup-service:8000/snapshots/abc/files?path=%2Fexport%2Fa%20b%26c');
  });

  it('asks for the whole server only when it says so', async () => {
    const api = host(() => ({ files: [] }));
    await backupsClient(api, 'server').files('abc', '/ram');
    await backupsClient(api).overview();
    expect(api.proxy.fetch.mock.calls.map((c) => c[1])).toEqual(['http://backup-service:8000/snapshots/abc/files?path=%2Fram&scope=server', 'http://backup-service:8000/me?lang=en']);
  });

  it('turns the local time into UTC and back', () => {
    const at = utcTime('06:30', new Date('2026-12-10T12:00:00'));
    expect(localTime(at.hour, at.minute, new Date('2026-12-10T12:00:00'))).toBe('06:30');
    expect(utcTime('')).toBeNull();
  });

  it('shows the state, the schedule and the backups', async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    setApi(host(() => ({ prepared: { ok: true, at: '2026-12-10T03:00:00Z' }, recoverySaved: false, status: 'success', lastAt: 1, nextAt: 2,
      destination: { kind: 'sftp', where: 'bk@nas:konbi', healthy: true }, schedule: { hour: 4, minute: 0, enabled: true, daily: 7, weekly: 4, monthly: 6 },
      snapshots: [{ id: 'abc', time: 1, size: 9 }], admin: false, missed: ['mail'], running: null })));
    const el = document.createElement('div');
    await act(async () => { createRoot(el).render(h(BackupsPage)); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(el.querySelectorAll('[data-kit="Card"]').length).toBe(3);
    expect(el.textContent).toContain('bk@nas:konbi');
    expect(el.textContent).toContain('key.needed');
    expect(el.textContent).toContain('missed');
    expect(el.querySelector('[data-kit="Segmented"]')).toBeNull();     // not an administrator
  });

  it('has the same words in both languages', () => {
    const { locales } = JSON.parse(readFileSync('manifest.json', 'utf8'));
    expect(Object.keys(locales.fr)).toEqual(Object.keys(locales.en));
  });
});
