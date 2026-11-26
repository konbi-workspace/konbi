// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { setApi } from '../src/lib/host.js';
import { SettingsSection } from '../src/ui/settings-section.js';
import { slots } from '../src/index.js';

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
afterEach(cleanup);

async function show(handlers) {
  const api = fakeApi({ translations: manifest.locales, handlers: { 'config.get': async () => ({ serverUrl: 'https://files.example.com' }), ...handlers } });
  setApi(api);
  await act(async () => { render(React.createElement(SettingsSection)); });
  return api;
}

describe('settings section', () => {
  it('is the plugin\'s settings slot', () => expect(slots['settings-section'].component).toBe(SettingsSection));

  it('connects by signing in: approve server, open the page, poll, show the account', async () => {
    let accounts = [];
    const O = 'https://files.example.com';
    const api = await show({
      'proxy.accounts': async () => accounts,
      'proxy.connect': async () => { accounts = [{ credentialId: 'sftpgo', connected: false, origin: O }]; return { connected: false, origin: O }; },
      'proxy.fetch': async (_c, url) => {
        if (url.endsWith('/konbi-connect/flow')) return { status: 200, ok: true, headers: {}, body: JSON.stringify({ login_url: `${O}/konbi-connect/approve?flow=f`, poll_endpoint: `${O}/konbi-connect/poll`, poll_token: 't', code: 'ABCD-EFGH' }) };
        if (url.endsWith('/konbi-connect/poll')) { accounts = [{ credentialId: 'sftpgo', connected: true, origin: O, username: 'alice' }]; return { status: 200, ok: true, headers: {}, body: '{"captured":true}' }; }
        return { status: 200, ok: true, headers: {}, body: [{ name: 'a', mode: 420 }, { name: 'b', mode: 420 }] };
      },
    });
    expect(screen.getByText('SFTPGo isn\'t connected')).toBeTruthy();
    expect(screen.getByText(/Server: files\.example\.com/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Connect SFTPGo' })); });
    expect(api.calls('proxy.connect')[0].args[1].mode).toBe('signin');
    expect(api.calls('ui.openExternalUrl')[0].args[0]).toBe(`${O}/konbi-connect/approve?flow=f`);
    expect(screen.getByText('Connected to SFTPGo at files.example.com as alice')).toBeTruthy();
    expect(screen.getByText('Your home folder has 2 items.')).toBeTruthy();
    expect(api.calls('toast.success')[0].args[0]).toBe('SFTPGo is connected (files.example.com).');
  });

  it('still offers an admin-issued key', async () => {
    let accounts = [];
    const api = await show({
      'proxy.accounts': async () => accounts,
      'proxy.connect': async () => { accounts = [{ credentialId: 'sftpgo', connected: true, origin: 'https://files.example.com' }]; return { connected: true, origin: 'https://files.example.com' }; },
      'proxy.fetch': async () => ({ status: 200, ok: true, headers: {}, body: [] }),
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Use an API key' })); });
    expect(api.calls('proxy.connect')[0].args[1].mode).toBe('password');
    expect(screen.getByText('Connected to SFTPGo at files.example.com')).toBeTruthy();
  });

  it('says when the stored key stopped working', async () => {
    await show({
      'proxy.accounts': async () => [{ credentialId: 'sftpgo', connected: true, origin: 'https://files.example.com' }],
      'proxy.fetch': async () => ({ status: 400, ok: false, headers: {}, body: '{"error":"the provided api key is not valid"}' }),
    });
    expect(screen.getByText('SFTPGo doesn\'t accept the key any more')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect again' })).toBeTruthy();
  });

  it('disconnects', async () => {
    let accounts = [{ credentialId: 'sftpgo', connected: true, origin: 'https://files.example.com' }];
    const api = await show({
      'proxy.accounts': async () => accounts,
      'proxy.disconnect': async () => { accounts = []; return true; },
      'proxy.fetch': async () => ({ status: 200, ok: true, headers: {}, body: [] }),
    });
    expect(screen.getByText('Your home folder has 0 items.')).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Disconnect' })); });
    expect(api.calls('proxy.fetch').some((c) => c.args[1].endsWith('/konbi-connect/revoke'))).toBe(true);
    expect(api.calls('proxy.disconnect')).toHaveLength(1);
    expect(screen.getByText('SFTPGo isn\'t connected')).toBeTruthy();
  });
});

describe('locales', () => {
  it('has every string the code uses, in English and German', () => {
    const src = ['src/lib/errors.js', 'src/ui/connection-ui.js'].map((f) => readFileSync(f, 'utf8')).join('\n');
    const used = new Set([...src.matchAll(/\bt\('([a-z_.A-Z]+)'/g)].map((m) => m[1]));
    const errors = readFileSync('src/lib/errors.js', 'utf8').match(/ERROR_CODES = \[([^\]]+)\]/)[1].match(/'(\w+)'/g).map((s) => `error.${s.slice(1, -1)}`);
    for (const key of [...used, ...errors]) {
      expect(manifest.locales.en[key], `en ${key}`).toBeTruthy();
      expect(manifest.locales.de[key], `de ${key}`).toBeTruthy();
    }
  });
});
