import { describe, expect, it } from 'vitest';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { createClient } from '../src/lib/client.js';
import { dateInDays, defaultShareOptions, expiresAtFrom, generatePassword, linkBlock, shareEntries } from '../src/lib/shares.js';

const t = (k, v = {}) => `${k}${Object.keys(v).length ? JSON.stringify(v) : ''}`;

function server({ location = '/api/v2/user/shares/AbC123', list = [] } = {}) {
  return fakeApi({ handlers: { 'proxy.fetch': async (_c, url, init) => {
    if (init.method === 'POST') return { status: 201, ok: true, headers: location ? { Location: location } : {}, body: '{"message":"Share created"}' };
    if (init.method === 'DELETE') return { status: 200, ok: true, headers: {}, body: '{}' };
    return { status: 200, ok: true, headers: {}, body: list };
  } } });
}

describe('shares', () => {
  it('creates a read share per file and builds the public URL from Location', async () => {
    const api = server();
    const links = await shareEntries(createClient(api, 'https://f'), [{ path: '/r.pdf', name: 'r.pdf', size: 2048 }],
      { usePassword: true, password: ' secret-pw ', includePassword: false, expireDate: '2026-12-10' });
    expect(links[0]).toMatchObject({ id: 'AbC123', url: 'https://f/web/client/pubshares/AbC123', password: 'secret-pw', includePassword: false });
    const body = JSON.parse(api.calls('proxy.fetch')[0].args[2].body);
    expect(body).toMatchObject({ name: 'Bulwark - r.pdf', scope: 1, paths: ['/r.pdf'], password: 'secret-pw', description: 'Created from Bulwark Mail' });
    expect(body.expires_at).toBe(new Date(2026, 11, 10, 23, 59, 59).getTime());
  });
  it('finds the id in the list when the proxy hides Location', async () => {
    const api = server({ location: '', list: [
      { id: 'old', name: 'Bulwark: a', created_at: 1 }, { id: 'new', name: 'Bulwark: a', created_at: 2 }, { id: 'x', name: 'other', created_at: 3 },
    ] });
    expect((await createClient(api, 'https://f').createShare({ paths: ['/a'], name: 'Bulwark: a' })).id).toBe('new');
  });
  it('lists shares newest first and revokes by id', async () => {
    const api = server({ list: [{ id: 'a', name: 'A', paths: ['/a'], created_at: 1, password: '[**redacted**]' }, { id: 'b', name: 'B', created_at: 5 }] });
    const c = createClient(api, 'https://f');
    const shares = await c.listShares();
    expect(shares.map((s) => s.id)).toEqual(['b', 'a']);
    expect(shares[1]).toMatchObject({ hasPassword: true, paths: ['/a'] });
    await c.deleteShare('a');
    expect(api.calls('proxy.fetch').at(-1).args[1]).toBe('https://f/api/v2/user/shares/a');
  });
  it('names shares the way SFTPGo accepts', async () => {
    const { shareName } = await import('../src/lib/shares.js');
    expect(shareName('Re: a/b')).toBe('Bulwark - Re- a-b');
    expect(shareName('')).toBe('Bulwark - file');
  });
  it('makes passwords without look-alikes', () => {
    const p = generatePassword();
    expect(p).toHaveLength(16);
    expect(p).not.toMatch(/[0O1lI]/);
  });
  it('defaults from the settings', () => {
    expect(defaultShareOptions({ passwordProtect: false, expiryDays: 0 })).toMatchObject({ usePassword: false, password: '', expireDate: '' });
    const d = defaultShareOptions({});
    expect(d.usePassword).toBe(true);
    expect(d.password).toHaveLength(16);
    expect(d.expireDate).toBe(dateInDays(14));
    expect(expiresAtFrom('')).toBe(0);
  });
  it('builds a link block that escapes names and drops non-http links', () => {
    const block = linkBlock(t, [
      { name: '<b>x</b>.pdf', url: 'https://f/web/client/pubshares/1', size: 1024, password: 'pw', includePassword: true, expireDate: '2026-12-10' },
      { name: 'evil', url: 'javascript:alert(1)' },
    ], 'en');
    expect(block.html).toContain('&lt;b&gt;x&lt;/b&gt;.pdf');
    expect(block.html).not.toContain('javascript:');
    expect(block.html).toContain('links.password{&quot;password&quot;:&quot;pw&quot;}');
    expect(block.text.split('\n')).toHaveLength(2);
  });
});

describe('offload (F3)', () => {
  it('puts files in a folder per day under the setting', async () => {
    const { offloadFolder } = await import('../src/lib/offload.js');
    const d = new Date(2026, 10, 26);
    expect(offloadFolder({}, d)).toBe('/Mail attachments/2026-11-26');
    expect(offloadFolder({ uploadFolder: 'Out/Big' }, d)).toBe('/Out/Big/2026-11-26');
    expect(offloadFolder({ uploadFolder: '../x' }, d)).toBe('/Mail attachments/2026-11-26');
  });
  it('offers only from the size on, when on and connected', async () => {
    const { shouldOffer } = await import('../src/lib/offload.js');
    const api = (settings, connected = true) => fakeApi({ settings, handlers: { 'proxy.accounts': async () => [{ credentialId: 'sftpgo', connected }] } });
    const MB = 1024 * 1024;
    expect(await shouldOffer(api({}), { size: 10 * MB })).toBe(true);
    expect(await shouldOffer(api({}), { size: 9 * MB })).toBe(false);
    expect(await shouldOffer(api({ offerLargeUpload: false }), { size: 50 * MB })).toBe(false);
    expect(await shouldOffer(api({}, false), { size: 50 * MB })).toBe(false);
  });
  it('uploads, shares, and returns the link block in place of the file', async () => {
    const { offloadFile } = await import('../src/lib/offload.js');
    const api = server();
    const file = Object.assign(new Blob([new Uint8Array(3)]), { name: 'big.zip' });
    const r = await offloadFile(api, createClient(api, 'https://f'), file, { folder: '/Mail attachments/2026-11-26', share: { usePassword: false, expireDate: '' } });
    expect(r).toMatchObject({ externalAttachment: true, path: '/Mail attachments/2026-11-26/big.zip', url: 'https://f/web/client/pubshares/AbC123' });
    expect(r.html).toContain('big.zip');
  });
});

describe('command palette (F8)', () => {
  it('offers Connect only while not connected', async () => {
    const { refreshCommands } = await import('../src/lib/commands.js');
    for (const connected of [true, false]) {
      const api = fakeApi({ handlers: { 'proxy.accounts': async () => [{ credentialId: 'sftpgo', connected }] } });
      await refreshCommands(api);
      const [surface, list] = api.calls('ui.setActions').at(-1).args;
      expect(surface).toBe('command-palette');
      expect(list.map((c) => c.id)).toEqual(connected ? ['open-files', 'open-shares'] : ['open-files', 'open-shares', 'connect']);
    }
  });
});

describe('request files (F5)', () => {
  it('makes the folder and a write share to it, with the upload page URL', async () => {
    const { createRequest, requestBlock, requestRoot } = await import('../src/lib/requests.js');
    const api = server();
    const link = await createRequest(createClient(api, 'https://f'), {
      root: requestRoot({}), name: 'From Bob', maxUses: 3, options: { usePassword: true, password: 'pw-12345678', includePassword: true, expireDate: '' },
    });
    expect(link).toMatchObject({ folder: '/Mail attachments/Requests/From Bob', url: 'https://f/web/client/pubshares/AbC123/upload' });
    const [mkdir, share] = api.calls('proxy.fetch').map((c) => c.args);
    expect(mkdir[1]).toContain('/dirs?path=%2FMail%20attachments%2FRequests%2FFrom%20Bob');
    expect(JSON.parse(share[2].body)).toMatchObject({ scope: 2, paths: ['/Mail attachments/Requests/From Bob'], max_tokens: 3, password: 'pw-12345678' });
    expect(requestBlock(t, link).html).toContain('/upload">');
  });
});

describe('app routes', () => {
  it('maps page paths to folders and link lists', async () => {
    const { parseRoute, pagePath } = await import('../src/lib/routes.js');
    expect(parseRoute('')).toEqual({ kind: 'files', target: '/' });
    expect(parseRoute('Projects/2026')).toEqual({ kind: 'files', target: '/Projects/2026' });
    expect(parseRoute('~shares')).toEqual({ kind: 'shares', id: null });
    expect(parseRoute('~uploads/AbC')).toEqual({ kind: 'uploads', id: 'AbC' });
    expect(parseRoute('a/../../etc')).toEqual({ kind: 'files', target: '/' });
    expect(pagePath('/a b')).toBe('a b');
  });
});
