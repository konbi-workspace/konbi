import { fakeDrive } from '../test-utils/fake-drive.mjs';
import { describe, expect, it } from 'vitest';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { createClient, BUFFERED_LIMIT } from '../src/lib/client.js';
import { attachEntries, mimeType } from '../src/lib/attach.js';
import { emlName, saveAttachment, saveMessage } from '../src/lib/save.js';
import { breadcrumb } from '../src/lib/paths.js';

const res = (status, body = '') => ({ status, ok: status < 300, headers: {}, body });
const O = 'https://f';

/** A fake SFTPGo: one folder listing, records uploads. */
function sftpgo(names = [], extra = {}) {
  return fakeApi({ handlers: {
    'proxy.fetch': async (_c, url, init) => {
      if (url.includes('/dirs?') && (init.method ?? 'GET') === 'GET') return res(200, names.map((name) => ({ name, mode: 420, size: 1 })));
      if (url.includes('/files/upload?')) return res(201, '{"message":"ok"}');
      if (url.includes('/file-actions/move?')) return res(200, '{}');
      if (url.includes('/dirs?')) return res(201, '{}');
      if (url.includes('/files?')) return res(200, new Uint8Array([1, 2, 3]).buffer);
      return res(404);
    },
    'jmap.uploadBlob': async (_b, name, type) => ({ blobId: 'B-' + name, size: 3, type }),
    'email.getAttachment': async () => ({ name: 'r.pdf', type: 'application/pdf', size: 3, data: new ArrayBuffer(3) }),
    'email.getRaw': async () => new ArrayBuffer(5),
    ...extra,
  } });
}

describe('client file calls', () => {
  it('downloads, uploads with mkdir_parents and makes folders', async () => {
    const api = sftpgo();
    const c = createClient(api, O);
    expect([...await c.download({ path: '/a b.txt', size: 3 })]).toEqual([1, 2, 3]);
    await c.upload('/x/y.txt', new ArrayBuffer(1));
    await c.mkdir('/New');
    const urls = api.calls('proxy.fetch').map((x) => [x.args[2].method ?? 'GET', x.args[1]]);
    expect(urls).toEqual([
      ['GET', 'https://f/api/v2/user/files?path=%2Fa%20b.txt'],
      ['POST', 'https://f/api/v2/user/files/upload?path=%2Fx%2Fy.txt&mkdir_parents=true'],
      ['POST', 'https://f/api/v2/user/dirs?path=%2FNew&mkdir_parents=true'],
    ]);
  });
  it('refuses downloads over the proxy limit without asking', async () => {
    const api = sftpgo();
    await expect(createClient(api, O).download({ path: '/big', name: 'big', size: BUFFERED_LIMIT + 1 })).rejects.toMatchObject({ code: 'too_large', detail: 'big' });
    expect(api.calls('proxy.fetch')).toHaveLength(0);
  });
  it('treats a missing folder as empty in names()', async () => {
    const api = fakeApi({ handlers: { 'proxy.fetch': async () => res(404, '{"error":"not found"}') } });
    expect(await createClient(api, O).names('/nope')).toEqual([]);
  });
  it('links to the web client folder', () => {
    expect(createClient(sftpgo(), O).webUrl('/Mail')).toBe('https://f/web/client/files?path=%2FMail');
  });
});

describe('attachEntries', () => {
  it('downloads, uploads to the mail server and attaches each file', async () => {
    const api = sftpgo();
    const got = [];
    const names = await attachEntries(api, createClient(api, O), [
      { path: '/r.pdf', name: 'r.pdf', size: 3 }, { path: '/n.txt', name: 'n.txt', size: 3 },
    ], { onAttach: async (b) => { got.push(b); return true; } });
    expect(names).toEqual(['r.pdf', 'n.txt']);
    expect(got[0]).toEqual({ blobId: 'B-r.pdf', name: 'r.pdf', type: 'application/pdf', size: 3 });
  });
  it('stops when the composer refuses a file', async () => {
    const api = sftpgo();
    await expect(attachEntries(api, createClient(api, O), [{ path: '/a', name: 'a', size: 1 }], { onAttach: async () => false }))
      .rejects.toMatchObject({ code: 'attach_refused', detail: 'a' });
  });
  it('reports mail-server failures as mail errors, not Drive errors', async () => {
    const api = sftpgo([], { 'jmap.uploadBlob': async () => { throw new Error('429 Too Many Requests'); } });
    await expect(attachEntries(api, createClient(api, O), [{ path: '/a', name: 'a', size: 1 }], { onAttach: async () => true }))
      .rejects.toMatchObject({ code: 'mail_rate_limited' });
  });
  it('guesses common types', () => {
    expect(mimeType('X.PDF')).toBe('application/pdf');
    expect(mimeType('noext')).toBe('application/octet-stream');
  });
});

describe('saving', () => {
  it('saves an attachment under a free name', async () => {
    const api = sftpgo(['r.pdf']);
    const path = await saveAttachment(api, createClient(api, O), { emailId: 'E', blobId: 'B', name: 'r.pdf' }, '/Mail');
    expect(path).toBe('/Mail/r (2).pdf');
    const up = api.calls('proxy.fetch').find((x) => x.args[1].includes('/files/upload'));
    expect(up.args[1]).toContain('path=%2FMail%2Fr%20(2).pdf');
  });
  it('saves a message as <subject>.eml', async () => {
    const api = sftpgo();
    expect(await saveMessage(api, createClient(api, O), { emailId: 'E', name: emlName('Invoice: 11/2026') }, '/')).toBe('/Invoice- 11-2026.eml');
    expect(emlName('  ')).toBe('message.eml');
  });
});

describe('breadcrumb', () => {
  it('lists the folders from the top', () => {
    expect(breadcrumb('/a/b')).toEqual([{ name: '', path: '/' }, { name: 'a', path: '/a' }, { name: 'b', path: '/a/b' }]);
  });
});

describe('locales', () => {
  it('use the host placeholder style {name}, never {{name}}', async () => {
    const { readFileSync } = await import('node:fs');
    const m = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
    for (const loc of Object.values(m.locales)) for (const v of Object.values(loc)) expect(v).not.toMatch(/\{\{/);
  });
});

import { canDownload, deleteEntry, renameEntry } from '../src/lib/files.js';
import { pagePath } from '../src/ui/files-page.js';

describe('Files page helpers', () => {
  it('maps Drive paths to page paths', () => {
    expect(pagePath('/')).toBe('');
    expect(pagePath('/Projects/2026')).toBe('Projects/2026');
  });
  it('renames through file-actions/move, keeping the folder', async () => {
    const api = sftpgo([], { 'ui.prompt': async () => ({ name: 'new.txt' }) });
    expect(await renameEntry(api, createClient(api, O), { path: '/a/old.txt', name: 'old.txt' })).toBe('/a/new.txt');
    expect(api.calls('proxy.fetch').at(-1).args[1]).toBe('https://f/api/v2/user/file-actions/move?path=%2Fa%2Fold.txt&target=%2Fa%2Fnew.txt');
  });
  it('moves to the trash, and only after confirmation', async () => {
    let yes = false;
    const drive = fakeDrive({ '/x.txt': 'x', '/D': null });
    const api = fakeApi({ handlers: drive.handlers({ 'ui.confirm': async () => yes }) });
    const c = createClient(api, O);
    expect(await deleteEntry(api, c, { path: '/x.txt', name: 'x.txt' })).toBe(false);
    expect(api.calls('proxy.fetch')).toHaveLength(0);
    yes = true;
    await deleteEntry(api, c, { path: '/x.txt', name: 'x.txt' });
    await deleteEntry(api, c, { path: '/D', name: 'D', isDir: true });
    expect(drive.paths().filter((p) => p.endsWith('/files/x.txt') || p.endsWith('/files/D'))).toHaveLength(2);
    expect(drive.items.has('/x.txt') || drive.items.has('/D')).toBe(false);
  });
  it('never downloads pages or programs', () => {
    expect(canDownload({ name: 'a.pdf', size: 1 })).toBe(true);
    expect(canDownload({ name: 'a.html', size: 1 })).toBe(false);
    expect(canDownload({ name: 'D', isDir: true })).toBe(false);
  });
});
