// The trash, copies and moves (SPEC F25, F26) against a small SFTPGo in memory.
import { describe, expect, it } from 'vitest';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { fakeDrive } from '../test-utils/fake-drive.mjs';
import { createClient } from '../src/lib/client.js';
import { deleteEntry, renameEntry } from '../src/lib/files.js';
import { KEEP_DAYS, TRASH, destroyItem, emptyTrash, listTrash, purgeDaily, purgeTrash, restoreItem, trashEntry } from '../src/lib/trash.js';
import { copyInto, forEachEntry, freePath, moveInto } from '../src/lib/transfer.js';

const make = (tree, opts = {}, handlers = {}) => {
  const drive = fakeDrive(tree, opts);
  const api = fakeApi({ handlers: drive.handlers(handlers) });
  return { drive, api, client: createClient(api, 'https://f.example', { sleep: async () => {} }) };
};
const file = (path) => ({ path, name: path.split('/').pop(), isDir: false, size: 1 });
const dir = (path) => ({ ...file(path), isDir: true, size: 0 });
const day = 24 * 60 * 60 * 1000;

describe('trash', () => {
  it('keeps what is deleted, and puts it back where it was', async () => {
    const { drive, client } = make({ '/Work/Plans/.env': 'secret', '/Work/note.txt': 'n' });
    await trashEntry(make({}).api, client, file('/Work/Plans/.env'));
    expect(drive.items.has('/Work/Plans/.env')).toBe(false);
    expect((await client.list('/')).map((e) => e.name)).toEqual(['Work']);       // the trash isn't listed
    const [item] = await listTrash(client);
    expect(item).toMatchObject({ name: '.env', from: '/Work/Plans/.env', isDir: false });
    expect(await restoreItem(client, item)).toBe('/Work/Plans/.env');            // the dot stays
    expect(drive.text('/Work/Plans/.env')).toBe('secret');
    expect(await listTrash(client)).toEqual([]);
  });
  it('restores beside a newer file of the name, and into a folder that is gone', async () => {
    const { drive, api, client } = make({ '/A/B/f.txt': 'old' });
    await trashEntry(api, client, file('/A/B/f.txt'));
    await trashEntry(api, client, dir('/A'));
    await client.upload('/A/B/f.txt', new TextEncoder().encode('new'));
    const items = await listTrash(client);
    expect(await restoreItem(client, items.find((i) => i.name === 'f.txt'))).toBe('/A/B/f (2).txt');
    expect(drive.text('/A/B/f.txt')).toBe('new');
    await client.remove(dir('/A'));
    await trashEntry(api, client, await client.upload('/C/D/g', new Uint8Array(1)).then(file));
    await client.remove(dir('/C'));
    expect(await restoreItem(client, (await listTrash(client)).find((i) => i.name === 'g'))).toBe('/C/D/g');
  });
  it('deletes for good, one or all, and what is older than 30 days', async () => {
    const { drive, api, client } = make({ '/a': '1', '/b': '2', '/c': '3' });
    const now = Date.parse('2026-12-05T00:00:00Z');
    await trashEntry(api, client, file('/a'), { now: now - (KEEP_DAYS + 1) * day });
    await trashEntry(api, client, file('/b'), { now: now - day });
    await trashEntry(api, client, file('/c'), { now });
    drive.items.set(`${TRASH}/not-ours`, null);
    expect(await purgeTrash(client, { now })).toBe(1);
    expect((await listTrash(client)).map((i) => i.name)).toEqual(['c', 'b']);
    await destroyItem(client, (await listTrash(client))[0]);
    await emptyTrash(client);
    expect(await listTrash(client)).toEqual([]);
    expect(drive.items.has(`${TRASH}/not-ours`)).toBe(true);
    expect(await purgeDaily(api, client, { now })).toBe(0);
    await trashEntry(api, client, await client.upload('/d', new Uint8Array(1)).then(file), { now: now - 40 * day });
    expect(await purgeDaily(api, client, { now: now + 1000 })).toBe(0);          // once a day
    expect(await purgeDaily(api, client, { now: now + 2 * day })).toBe(1);
  });
  it('is empty before anything was deleted', async () => {
    expect(await listTrash(make({}).client)).toEqual([]);
  });
  it('leaves shared and network folders, and what holds them, alone', async () => {
    const { drive, api, client } = make({ '/Team': null, '/Own/NAS': null }, { shared: [{ name: 'Team', path: '/Team' }], mounts: [{ id: 'n', path: '/Own/NAS' }] });
    await expect(trashEntry(api, client, dir('/Team'))).rejects.toMatchObject({ code: 'shared_delete' });
    await expect(trashEntry(api, client, dir('/Own/NAS'))).rejects.toMatchObject({ code: 'network_delete' });
    await expect(trashEntry(api, client, dir('/Own'))).rejects.toMatchObject({ code: 'shared_held', detail: 'NAS' });
    expect(drive.paths()).toEqual(['/Own', '/Own/NAS', '/Team']);
  });
  it('never moves a network folder itself, nor anything while it cannot tell', async () => {
    let down = false;
    const { drive, api, client } = make({ '/NAS/f': 'x', '/b': null }, { mounts: [{ id: 'n', path: '/NAS' }] });
    const inner = drive.fetch;
    const broken = fakeApi({ handlers: drive.handlers({ 'proxy.fetch': async (c, url, init) => (down && c === 'projects' ? { status: 502, ok: false, headers: {}, body: '' } : inner(c, url, init)) }) });
    await expect(moveInto(api, client, dir('/NAS'), '/b')).rejects.toMatchObject({ code: 'network_fixed' });
    await expect(renameEntry(fakeApi({ handlers: drive.handlers({ 'ui.prompt': async () => ({ name: 'other' }) }) }), client, dir('/NAS'))).rejects.toMatchObject({ code: 'network_fixed' });
    down = true;
    await expect(moveInto(broken, client, dir('/NAS'), '/b')).rejects.toMatchObject({ code: 'unreachable' });
    await expect(trashEntry(broken, client, dir('/NAS'))).rejects.toMatchObject({ code: 'unreachable' });
    expect(drive.paths()).toEqual(['/NAS', '/NAS/f', '/b']);
  });
  it('leaves nothing behind when the move fails, and offers deleting for good only when there is no room', async () => {
    let status = 413;
    let answers = [true, false];
    const { drive, api, client } = make({ '/big': 'x' }, { fail: (what) => (what === 'file-actions/move' ? status : 0) }, { 'ui.confirm': async () => answers.shift() });
    expect(await deleteEntry(api, client, file('/big'))).toBe(false);           // said no to deleting for good
    expect(drive.paths()).toEqual([TRASH, '/big']);
    status = 403; answers = [true];
    await expect(deleteEntry(api, client, file('/big'))).rejects.toMatchObject({ code: 'forbidden' });
    status = 413; answers = [true, true];
    expect(await deleteEntry(api, client, file('/big'))).toBe(true);
    expect(drive.items.has('/big')).toBe(false);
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
