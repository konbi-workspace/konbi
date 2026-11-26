import { describe, expect, it } from 'vitest';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { createClient, sftpgoRequest, toEntry } from '../src/lib/client.js';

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
