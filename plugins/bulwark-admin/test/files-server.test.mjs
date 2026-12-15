// @vitest-environment jsdom
// Home > Administration > File server: the plain parts and the views with a fake service.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { VIEWS } from '../src/ui/files-server.js';
import { protocolText, size, testText } from '../src/lib/files.js';

const locales = JSON.parse(readFileSync('manifest.json', 'utf8')).locales;
const en = locales.en;
const t = (key, values = {}) => (en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => values[k]);
const api = { i18n: { t, getLocale: () => 'en' }, toast: { success: vi.fn(), error: vi.fn() } };
afterEach(cleanup);

describe('the plain parts', () => {
  it('writes sizes as people read them', () => {
    expect([0, 999, 1500, 2_300_000, 5_368_709_120].map((b) => size('en', b))).toEqual(['0 B', '999 B', '1.5 KB', '2.3 MB', '5.4 GB']);
  });
  it('says what a test found and how one is connected', () => {
    expect(testText(t, { ok: true, ms: 42 })).toBe('Answers (42 ms)');
    expect(testText(t, { ok: false, why: 'silent' })).toMatch(/^No answer/);
    expect(testText(t, { ok: false, why: 'weird' })).toBe('Test failed');
    expect(['HTTP', 'HTTPShare', 'DAV', 'SSH', 'SFTP'].map((p) => protocolText(t, p))).toEqual(['Drive', 'Drive', 'WebDAV', 'SFTP', 'SFTP']);
  });
  it('has every text in French too', () => {
    expect(Object.keys(en).filter((k) => (k.startsWith('files.') || k.startsWith('err.')) && !(k in locales.fr))).toEqual([]);
  });
});

describe('the views', () => {
  it('cuts someone off', async () => {
    const svc = { connections: vi.fn(async () => [{ id: 'SFTP_1', user: 'ada', protocol: 'SFTP', since: '2026-12-15T05:00:00Z', transfers: [] }]), disconnect: vi.fn(async () => ({})) };
    render(h(VIEWS.connections, { api, svc }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cut off' }));
    await waitFor(() => expect(svc.disconnect).toHaveBeenCalledWith('SFTP_1'));
  });
  it('tests a network folder and says the tunnel is silent', async () => {
    const svc = { folders: vi.fn(async () => ({ network: [{ name: 'net-lip-1a2b3c4d', title: 'vostro1', description: 'Network folder of lip', endpoint: '172.17.0.1:22031', users: ['lip'] }], shared: [] })),
      testFolder: vi.fn(async () => ({ ok: false, why: 'silent' })) };
    render(h(VIEWS.network, { api, svc }));
    expect(await screen.findByText('vostro1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    expect(await screen.findByText(/No answer/)).toBeTruthy();
    expect(svc.testFolder).toHaveBeenCalledWith('net-lip-1a2b3c4d');
  });
  it('forgives a watched address', async () => {
    const svc = { filesBlocked: vi.fn(async () => [{ id: '3131', ip: '1.1.1.1', score: 3, until: null }]), filesUnblock: vi.fn(async () => ({})) };
    render(h(VIEWS.blocked, { api, svc }));
    expect(await screen.findByText('watched, score 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Forgive' }));
    await waitFor(() => expect(svc.filesUnblock).toHaveBeenCalledWith('3131'));
  });
});
