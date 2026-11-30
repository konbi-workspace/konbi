// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { connectionMessage, useConnection } from '../src/ui/connection-ui.js';
import { slots } from '../src/index.js';

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
const O = 'https://files.example.com';
afterEach(cleanup);

async function connection(handlers, config = {}) {
  const api = fakeApi({ translations: manifest.locales, handlers: { 'config.get': async () => ({ serverUrl: O, ...config }), ...handlers } });
  const hook = renderHook(() => useConnection(api));
  await waitFor(() => expect(hook.result.current.status).not.toBe('loading'));
  return { api, hook, says: () => connectionMessage(api.i18n.t, hook.result.current) };
}

describe('settings', () => {
  it('has none: no page in Settings, no preferences, no permission for either', () => {
    expect(Object.keys(slots)).not.toContain('settings-section');
    expect(manifest.settingsSchema).toBeUndefined();
    expect(manifest.permissions).not.toContain('ui:settings-section');
  });
});

describe('connecting', () => {
  it('connects by signing in: approve server, open the page, poll, show the account', async () => {
    let accounts = [];
    const c = await connection({
      'proxy.accounts': async () => accounts,
      'proxy.connect': async () => { accounts = [{ credentialId: 'sftpgo', connected: false, origin: O }]; return { connected: false, origin: O }; },
      'proxy.fetch': async (_c, url) => {
        if (url.endsWith('/konbi-connect/flow')) return { status: 200, ok: true, headers: {}, body: JSON.stringify({ login_url: `${O}/konbi-connect/approve?flow=f`, poll_endpoint: `${O}/konbi-connect/poll`, poll_token: 't', code: 'ABCD-EFGH' }) };
        if (url.endsWith('/konbi-connect/poll')) { accounts = [{ credentialId: 'sftpgo', connected: true, origin: O, username: 'alice' }]; return { status: 200, ok: true, headers: {}, body: '{"captured":true}' }; }
        return { status: 200, ok: true, headers: {}, body: [{ name: 'a', mode: 420 }, { name: 'b', mode: 420 }] };
      },
    });
    expect(c.says().title).toBe('Drive isn\'t connected');
    expect(c.says().text).toContain('Server: files.example.com');
    await act(async () => { await c.hook.result.current.connect(); });
    expect(c.api.calls('proxy.connect')[0].args[1].mode).toBe('signin');
    expect(c.api.calls('ui.openExternalUrl')[0].args[0]).toBe(`${O}/konbi-connect/approve?flow=f`);
    expect(c.hook.result.current.status).toBe('connected');
    expect(c.api.calls('toast.success')[0].args[0]).toBe('Drive is connected (files.example.com).');
  });

  it('asks for an admin-issued key when signing in is switched off', async () => {
    let accounts = [];
    const c = await connection({
      'proxy.accounts': async () => accounts,
      'proxy.connect': async () => { accounts = [{ credentialId: 'sftpgo', connected: true, origin: O }]; return { connected: true, origin: O }; },
      'proxy.fetch': async () => ({ status: 200, ok: true, headers: {}, body: [] }),
    }, { signIn: false });
    await act(async () => { await c.hook.result.current.connect(); });
    expect(c.api.calls('proxy.connect')[0].args[1].mode).toBe('password');
    expect(c.hook.result.current.status).toBe('connected');
  });

  it('says when the stored key stopped working', async () => {
    const c = await connection({
      'proxy.accounts': async () => [{ credentialId: 'sftpgo', connected: true, origin: O }],
      'proxy.fetch': async () => ({ status: 400, ok: false, headers: {}, body: '{"error":"the provided api key is not valid"}' }),
    });
    expect(c.hook.result.current.status).toBe('expired');
    expect(c.says().title).toBe('Drive doesn\'t accept the key any more');
  });
});

describe('locales', () => {
  it('has every string the connection uses, in English and German', () => {
    const src = ['src/lib/errors.js', 'src/ui/connection-ui.js', 'src/ui/dialog.js'].map((f) => readFileSync(f, 'utf8')).join('\n');
    const used = new Set([...src.matchAll(/\bt\('([a-z_.A-Z]+)'/g)].map((m) => m[1]));
    const errors = readFileSync('src/lib/errors.js', 'utf8').match(/ERROR_CODES = \[([^\]]+)\]/)[1].match(/'(\w+)'/g).map((s) => `error.${s.slice(1, -1)}`);
    for (const key of [...used, ...errors]) {
      expect(manifest.locales.en[key], `en ${key}`).toBeTruthy();
      expect(manifest.locales.de[key], `de ${key}`).toBeTruthy();
    }
  });
});
