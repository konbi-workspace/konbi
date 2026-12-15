// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { NetworkSettings } from '../src/ui/network-settings.js';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { projectsClient } from '../src/lib/projects.js';
import { reasonText, REASONS } from '../src/lib/mounts.js';
import manifest from '../manifest.json';

const res = (status, body) => ({ status, ok: status < 300, headers: {}, body: JSON.stringify(body) });
const api = (answer) => fakeApi({ handlers: {
  'proxy.accounts': async () => [{ credentialId: 'projects', connected: true, origin: 'https://k/' }],
  'proxy.fetch': async (credential, url, init) => answer(url, init),
} });

describe('network folders', () => {
  it('adds one through konbi, and says why it was refused', async () => {
    const a = api((url, init) => (init.method === 'POST' ? res(201, { path: '/NAS', fingerprints: ['SHA256:x'] }) : res(200, [])));
    const service = await projectsClient(a);
    expect(await service.addMount({ name: 'NAS', password: 'p' })).toEqual({ path: '/NAS', fingerprints: ['SHA256:x'] });
    expect(a.calls('proxy.fetch')[0].args[1]).toBe('https://k/drive/mounts');
    const refused = await projectsClient(api(() => res(400, { error: 'private address' })));
    expect(await refused.addMount({})).toEqual({ error: 'private address' });
  });
  it('removes one by its id', async () => {
    const a = api(() => res(200, { ok: true }));
    expect(await (await projectsClient(a)).removeMount('net-ada-1')).toBe(true);
    expect(a.calls('proxy.fetch')[0].args.slice(1)).toMatchObject(['https://k/drive/mounts/net-ada-1', { method: 'DELETE' }]);
  });
  it('has words for every refusal, in each language', () => {
    for (const lang of Object.keys(manifest.locales)) for (const end of [...Object.values(REASONS), 'other', 'load']) expect(manifest.locales[lang][`network.error.${end}`], `${lang} ${end}`).toBeTruthy();
    expect(reasonText((k) => k, 'something new')).toBe('network.error.other');
  });
});

describe('the page in Settings', () => {
  afterEach(cleanup);
  it('lists them, and offers to remove only one\'s own', async () => {
    const mine = { id: 'net-ada-1', name: 'NAS', path: '/NAS', host: 'h.example', port: 22, username: 'ada', remote: '/', removable: true };
    const theirs = { id: 'hdd', name: 'zion', path: '/zion', host: '', port: 0, username: '', remote: '', removable: false };
    const a = api(() => res(200, [mine, theirs]));
    await act(async () => { render(h(NetworkSettings, { api: a })); });
    expect(screen.getByText('zion')).toBeTruthy();
    expect(screen.getByText('ada@h.example:22 · /')).toBeTruthy();
    expect(screen.getAllByRole('button').filter((b) => /network\.removeOne/.test(b.getAttribute('aria-label') || b.textContent))).toHaveLength(1);
  });
});
