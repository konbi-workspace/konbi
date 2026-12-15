// @vitest-environment jsdom
// Home > Administration > Mail server: the plain parts, the page list, and the views with a fake service.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { adminPages } from '../src/index.js';
import { VIEWS } from '../src/ui/mail-server.js';
import { REJECT_SCORE, reportVerdict, soon, statusKey, strictnessOf } from '../src/lib/mail.js';

const en = JSON.parse(readFileSync('manifest.json', 'utf8')).locales.en;
const t = (key, values = {}) => (en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => values[k]);
const api = { i18n: { t, getLocale: () => 'en' }, toast: { success: vi.fn(), error: vi.fn() } };
afterEach(cleanup);

describe('the plain parts', () => {
  it('names the strictness of a score, or none', () => {
    expect([8, 5, 3, 4].map(strictnessOf)).toEqual(['lenient', 'balanced', 'strict', 'custom']);
  });
  it('warns three weeks before a certificate ends', () => {
    const now = Date.parse('2027-01-01T00:00:00Z');
    expect(soon('2027-01-15T00:00:00Z', now)).toBe(true);
    expect(soon('2027-03-01T00:00:00Z', now)).toBe(false);
  });
  it('reads statuses and reports', () => {
    expect(statusKey('TemporaryFailure')).toBe('mail.queue.temporary');
    expect(statusKey(undefined)).toBe('mail.queue.scheduled');
    expect([{ messages: 0 }, { messages: 3, failed: 0 }, { messages: 3, failed: 1 }].map(reportVerdict)).toEqual(['none', 'ok', 'failed']);
  });
  it('has every text in French too', () => {
    const fr = JSON.parse(readFileSync('manifest.json', 'utf8')).locales.fr;
    expect(Object.keys(en).filter((k) => k.startsWith('mail.') && !(k in fr))).toEqual([]);
  });
});

describe('Administration', () => {
  it('has the mail server as a page of its own; the file server stays a link', () => {
    const pages = adminPages(t, [{ id: 'stalwart', url: 'https://stalwart.example.com/' }, { id: 'sftpgo', url: 'https://files.example.com/web/admin' }]);
    expect(pages.map((p) => [p.id, p.link])).toEqual([['second-factor', undefined], ['mail-server', undefined], ['sftpgo', 'https://files.example.com/web/admin']]);
  });
});

describe('the views', () => {
  it('changes the strictness and the refusal', async () => {
    const s = { enabled: true, spamScore: 5, rejectScore: 0, greylist: false, trustContacts: true, trustReplies: true, learn: true };
    const svc = { spam: vi.fn(async () => s), setSpam: vi.fn(async () => s), updateRules: vi.fn(async () => ({})) };
    render(h(VIEWS.spam, { api, svc }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Strict' }));
    await waitFor(() => expect(svc.setSpam).toHaveBeenCalledWith({ spamScore: 3 }));
    fireEvent.click(screen.getByRole('switch', { name: 'Refuse the most suspicious' }));
    await waitFor(() => expect(svc.setSpam).toHaveBeenCalledWith({ rejectScore: REJECT_SCORE }));
    fireEvent.click(screen.getByRole('button', { name: 'Update the spam rules' }));
    await waitFor(() => expect(svc.updateRules).toHaveBeenCalled());
  });

  it('blocks an address for a week, and unblocks one', async () => {
    const s = { bans: { auth: 100, abuse: 0, scan: 30 }, banDays: 0, allowed: [],
      blocked: [{ id: 'b1', address: '45.91.64.10', reason: 'portScanning', since: '2026-12-14T18:49:58Z', until: null }] };
    const svc = { security: vi.fn(async () => s), setSecurity: vi.fn(async () => s), block: vi.fn(async () => ({})), unblock: vi.fn(async () => ({})), allow: vi.fn(), unallow: vi.fn() };
    render(h(VIEWS.security, { api, svc }));
    expect(await screen.findByText('45.91.64.10')).toBeTruthy();
    const boxes = screen.getAllByLabelText('IP address or network (203.0.113.0/24)');
    fireEvent.change(boxes[0], { target: { value: '203.0.113.7' } });
    fireEvent.change(screen.getByLabelText('For how long'), { target: { value: '7' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[0]);
    await waitFor(() => expect(svc.block).toHaveBeenCalledWith('203.0.113.7', 7));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(svc.unblock).toHaveBeenCalledWith('b1'));
    fireEvent.change(screen.getByLabelText('Wrong passwords'), { target: { value: '10' } });
    await waitFor(() => expect(svc.setSecurity).toHaveBeenCalledWith({ auth: 10 }));
  });

  it('asks before giving up a queued message', async () => {
    const q = [{ id: 'q1', from: 'lip@konbi.test', created: '2026-12-15T05:00:00Z', nextRetry: null, size: 1, to: [{ address: 'x@far.example', status: 'TemporaryFailure', detail: '421 busy', retries: 2 }] }];
    const svc = { mailQueue: vi.fn(async () => q), retryMail: vi.fn(async () => ({})), cancelMail: vi.fn(async () => ({})) };
    render(h(VIEWS.queue, { api, svc }));
    expect(await screen.findByText('x@far.example')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Give up' }));
    expect(svc.cancelMail).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Give up' }).at(-1));
    await waitFor(() => expect(svc.cancelMail).toHaveBeenCalledWith('q1'));
  });
});
