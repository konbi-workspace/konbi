import { describe, expect, it } from 'vitest';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { DOWNLOAD_LIMIT, createClient, sftpgoRequest, toEntry } from '../src/lib/client.js';

const ok = (body) => ({ status: 200, ok: true, headers: {}, body });
const noSleep = { sleep: async () => {} };

describe('client.list', () => {
  it('asks the user dirs endpoint through the proxy and sorts folders first', async () => {
    const api = fakeApi({ handlers: { 'proxy.fetch': async () => ok([
      { name: 'b.txt', size: 3, mode: 420, last_modified: '2026-11-26T10:07:57Z' },
      { name: 'Zeta', mode: 2147484141, last_modified: '2026-11-26T10:00:00Z' },
      { name: 'a.txt', size: 1, mode: 420 },
    ]) } });
    const entries = await createClient(api, 'https://files.example.com').list('/Mail attachments');
    const [credential, url, init] = api.calls('proxy.fetch')[0].args;
    expect(credential).toBe('sftpgo');
    expect(url).toBe('https://files.example.com/api/v2/user/dirs?path=%2FMail%20attachments');
    expect(init.responseType).toBe('json');
    expect(entries.map((e) => e.name)).toEqual(['Zeta', 'a.txt', 'b.txt']);
    expect(entries[0]).toMatchObject({ isDir: true, size: 0, path: '/Mail attachments/Zeta' });
    expect(entries[2].modified).toBe(Date.parse('2026-11-26T10:07:57Z'));
  });
  it('hides what Syncthing leaves in a synced folder (F33)', async () => {
    const api = fakeApi({ handlers: { 'proxy.fetch': async () => ok([
      { name: '.stfolder', mode: 2147484141 }, { name: '.stversions', mode: 2147484141 }, { name: 'a.txt', size: 1, mode: 420 },
      { name: '.syncthing.a.txt.tmp', size: 1, mode: 420 },
    ]) } });
    expect((await createClient(api, 'https://f').list('/Docs')).map((e) => e.name)).toEqual(['a.txt']);
  });
  it('accepts a JSON body given as text, and refuses other answers', async () => {
    let body = '[{"name":"x","mode":420,"size":1}]';
    const api = fakeApi({ handlers: { 'proxy.fetch': async () => ok(body) } });
    expect((await createClient(api, 'https://f').list('/')).map((e) => e.name)).toEqual(['x']);
    body = '<html>';
    await expect(createClient(api, 'https://f').list('/')).rejects.toMatchObject({ code: 'bad_answer' });
  });
  it('never sends a path with ..', async () => {
    const api = fakeApi({ handlers: { 'proxy.fetch': async () => ok([]) } });
    await expect(createClient(api, 'https://f').list('/a/../../etc')).rejects.toMatchObject({ code: 'bad_path' });
    expect(api.calls('proxy.fetch')).toHaveLength(0);
  });
  it('skips odd entries', () => {
    expect(toEntry('/', { name: '..', mode: 2147483648 })).toBe(null);
    expect(toEntry('/', {})).toBe(null);
  });
});

describe('client.list of a folder whose server is gone', () => {
  // A tunnel left open with nobody behind it: the request never ends unless cancelled.
  const hanging = () => fakeApi({ handlers: { 'proxy.fetch': (_c, _u, init) => new Promise((_, no) => {
    init.signal.addEventListener('abort', () => no(new Error('The request was cancelled')), { once: true });
  }) } });

  it('gives up after the limit, cancels the request, and says the server is not answering', async () => {
    const api = hanging();
    const err = await createClient(api, 'https://f.example', { listLimit: 30 }).list('/vostro1').catch((e) => e);
    expect(err.code).toBe('no_answer');
    expect(api.calls('proxy.fetch')).toHaveLength(1);
    expect(api.calls('proxy.fetch')[0].args[2].signal.aborted).toBe(true);
  });

  it('stays a cancel when the caller cancels first', async () => {
    const stop = new AbortController();
    const asked = createClient(hanging(), 'https://f.example', { listLimit: 5000 }).list('/vostro1', { signal: stop.signal });
    stop.abort();
    expect((await asked.catch((e) => e)).code).toBe('cancelled');
  });

  it('is tried again afresh, not from the failed answer', async () => {
    let n = 0;
    const api = fakeApi({ handlers: { 'proxy.fetch': (_c, _u, init) => (n++ === 0
      ? new Promise((_, no) => init.signal.addEventListener('abort', () => no(new Error('cancelled')), { once: true }))
      : Promise.resolve(ok([{ name: 'a.txt', size: 1, mode: 420 }]))) } });
    const client = createClient(api, 'https://f.example', { listLimit: 30 });
    await client.list('/vostro1').catch(() => {});
    expect((await client.list('/vostro1')).map((e) => e.name)).toEqual(['a.txt']);
  });
});

describe('sftpgoRequest retries', () => {
  it('retries a GET once after a network error', async () => {
    let n = 0;
    const api = fakeApi({ handlers: { 'proxy.fetch': async () => { if (n++ === 0) throw new Error('NetworkError'); return ok('[]'); } } });
    await sftpgoRequest(api, 'https://f/api/v2/user/dirs', {}, noSleep);
    expect(n).toBe(2);
  });
  it('waits for retry-after on 429, then gives up after the second try', async () => {
    const waits = [];
    const api = fakeApi({ handlers: { 'proxy.fetch': async () => ({ status: 429, ok: false, headers: { 'retry-after': '3' }, body: '' }) } });
    await expect(sftpgoRequest(api, 'https://f/x', {}, { sleep: async (ms) => waits.push(ms) })).rejects.toMatchObject({ code: 'rate_limited' });
    expect(waits).toEqual([3000]);
    expect(api.calls('proxy.fetch')).toHaveLength(2);
  });
  it('does not retry uploads or auth errors', async () => {
    const api = fakeApi({ handlers: { 'proxy.fetch': async () => { throw new Error('NetworkError'); } } });
    await expect(sftpgoRequest(api, 'https://f/x', { method: 'POST' }, noSleep)).rejects.toMatchObject({ code: 'unreachable' });
    expect(api.calls('proxy.fetch')).toHaveLength(1);
    const api2 = fakeApi({ handlers: { 'proxy.fetch': async () => ({ status: 401, ok: false, headers: {}, body: '' }) } });
    await expect(sftpgoRequest(api2, 'https://f/x', {}, noSleep)).rejects.toMatchObject({ code: 'auth' });
    expect(api2.calls('proxy.fetch')).toHaveLength(1);
  });
});

describe('client.download of a large file', () => {
  const MB = 1024 * 1024;
  const size = 40 * MB;
  const serve = (stamp = () => 'Thu, 03 Dec 2026 10:00:00 GMT') => fakeApi({ handlers: { 'proxy.fetch': async (_c, _url, init) => {
    const m = /bytes=(\d+)-(\d+)/.exec(init.headers?.Range ?? '');
    if (!m) return { status: 200, ok: true, headers: {}, body: new Uint8Array(3).buffer };
    const [from, to] = [Number(m[1]), Number(m[2])];
    return { status: 206, ok: true, headers: { 'content-range': `bytes ${from}-${to}/${size}`, 'last-modified': stamp(from) }, body: new Uint8Array(to - from + 1).fill(from / MB).buffer };
  } } });
  it('comes in pieces, in order, when the caller allows the size', async () => {
    const api = serve();
    const client = createClient(api, 'https://f');
    await expect(client.download({ path: '/big.pdf', size })).rejects.toMatchObject({ code: 'too_large' });
    const bytes = await client.download({ path: '/big.pdf', size }, { limit: DOWNLOAD_LIMIT });
    expect(bytes.byteLength).toBe(size);
    expect([bytes[0], bytes[16 * MB], bytes[size - 1]]).toEqual([0, 16, 32]);
    expect(api.calls('proxy.fetch').map((c) => c.args[2].headers.Range)).toEqual([`bytes=0-${16 * MB - 1}`, `bytes=${16 * MB}-${32 * MB - 1}`, `bytes=${32 * MB}-${size - 1}`]);
  });
  it('refuses pieces of two versions', async () => {
    const client = createClient(serve((from) => String(from)), 'https://f');
    await expect(client.download({ path: '/big.pdf', size }, { limit: DOWNLOAD_LIMIT })).rejects.toMatchObject({ code: 'changed' });
  });
  it('reads a version once, until something changes', async () => {
    const api = serve();
    const client = createClient(api, 'https://f');
    const file = { path: '/a.png', size: 3, modified: 5 };
    await client.read(file); await client.read(file);
    expect(api.calls('proxy.fetch')).toHaveLength(1);
    await client.read({ ...file, modified: 6 });
    await client.remove({ path: '/other' });
    await client.read(file);
    expect(api.calls('proxy.fetch')).toHaveLength(4);
  });
});
