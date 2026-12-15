// Copies, moves and deletions (SPEC F25, F26) against a small SFTPGo in memory.
import { describe, expect, it } from 'vitest';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { fakeDrive } from '../test-utils/fake-drive.mjs';
import { createClient } from '../src/lib/client.js';
import { deleteEntry, renameEntry } from '../src/lib/files.js';
import { copyInto, forEachEntry, freePath, moveInto } from '../src/lib/transfer.js';

const make = (tree, opts = {}, handlers = {}) => {
  const drive = fakeDrive(tree, opts);
  const api = fakeApi({ handlers: drive.handlers(handlers) });
  return { drive, api, client: createClient(api, 'https://f.example', { sleep: async () => {} }) };
};
const file = (path) => ({ path, name: path.split('/').pop(), isDir: false, size: 1 });
const dir = (path) => ({ ...file(path), isDir: true, size: 0 });

describe('network folders', () => {
  it('are never moved or deleted themselves, nor anything while that cannot be told', async () => {
    let down = false;
    const { drive, api, client } = make({ '/Own/NAS/f': 'x', '/b': null }, { mounts: [{ id: 'n', path: '/Own/NAS' }] }, { 'ui.confirm': async () => true });
    const inner = drive.fetch;
    const broken = fakeApi({ handlers: drive.handlers({ 'ui.confirm': async () => true, 'proxy.fetch': async (c, url, init) => (down && c === 'projects' ? { status: 502, ok: false, headers: {}, body: '' } : inner(c, url, init)) }) });
    await expect(moveInto(api, client, dir('/Own/NAS'), '/b')).rejects.toMatchObject({ code: 'network_fixed' });
    await expect(renameEntry(fakeApi({ handlers: drive.handlers({ 'ui.prompt': async () => ({ name: 'other' }) }) }), client, dir('/Own/NAS'))).rejects.toMatchObject({ code: 'network_fixed' });
    await expect(deleteEntry(api, client, dir('/Own/NAS'))).rejects.toMatchObject({ code: 'network_delete' });
    await expect(deleteEntry(api, client, dir('/Own'))).rejects.toMatchObject({ code: 'shared_held', detail: 'NAS' });
    down = true;
    await expect(moveInto(broken, client, dir('/Own/NAS'), '/b')).rejects.toMatchObject({ code: 'unreachable' });
    await expect(deleteEntry(broken, client, dir('/Own'))).rejects.toMatchObject({ code: 'unreachable' });
    expect(drive.paths()).toEqual(['/Own', '/Own/NAS', '/Own/NAS/f', '/b']);
  });
});

describe('hidden files', () => {
  it('are listed under their own path', async () => {
    const { client } = make({ '/.env': 'x', '/a/.git/c': 'y' });
    expect((await client.list('/')).map((e) => e.path)).toEqual(['/a', '/.env']);
    expect((await client.list('/a')).map((e) => e.path)).toEqual(['/a/.git']);
  });
});

describe('copies and moves', () => {
  it('never writes over anything', async () => {
    const { drive, api, client } = make({ '/x/a.txt': '1', '/y/a.txt': '2' });
    expect(await copyInto(client, file('/x/a.txt'), '/x')).toBe('/x/a (2).txt');
    expect(await copyInto(client, file('/x/a.txt'), '/y')).toBe('/y/a (2).txt');
    expect(await moveInto(api, client, file('/x/a.txt'), '/y')).toBe('/y/a (3).txt');
    expect(await moveInto(api, client, file('/y/a.txt'), '/y')).toBe(null);
    expect(drive.text('/y/a.txt')).toBe('2');
    expect(await freePath(client, '/x', '.gitignore')).toBe('/x/.gitignore');
  });
  it("doesn't put a folder into itself", async () => {
    const { api, client } = make({ '/p/q': null });
    await expect(copyInto(client, dir('/p'), '/p/q')).rejects.toMatchObject({ code: 'into_itself' });
    await expect(moveInto(api, client, dir('/p'), '/p')).rejects.toMatchObject({ code: 'into_itself' });
    expect(await copyInto(client, dir('/p'), '/')).toBe('/p (2)');
  });
  it("won't rename onto another file", async () => {
    const { api, client } = make({ '/a': '1', '/b': '2' }, {}, { 'ui.prompt': async () => ({ name: 'b' }) });
    await expect(renameEntry(api, client, file('/a'))).rejects.toMatchObject({ code: 'exists' });
  });
  it('goes on past a failure, but not past a lost connection', async () => {
    const act = async (e) => { if (e === 2) throw Object.assign(new Error('x'), { code: 'forbidden' }); if (e === 4) throw Object.assign(new Error('y'), { code: 'auth' }); };
    const result = await forEachEntry([1, 2, 3, 4, 5], act);
    expect([result.done, result.failed.map((f) => f.entry)]).toEqual([2, [2, 4]]);
  });
});
