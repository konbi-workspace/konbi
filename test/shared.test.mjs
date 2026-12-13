import { describe, expect, it } from 'vitest';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { createClient } from '../src/lib/client.js';
import { moveItem, removeItem } from '../src/lib/shared.js';
import { errorText } from '../src/lib/errors.js';

const O = 'https://f';
const res = (status, body = '') => ({ status, ok: status < 300, headers: {}, body: typeof body === 'string' ? body : JSON.stringify(body) });

/** A file server that answers `files` to moves and deletes; konbi's service, unless `service` is null. */
function server(files, service = {}) {
  return fakeApi({ handlers: {
    'proxy.accounts': async () => (service ? [{ credentialId: 'projects', connected: true, origin: 'https://k/' }] : []),
    'proxy.fetch': async (credential, url) => {
      if (credential !== 'projects') return res(files);
      if (url === 'https://k/drive/mounts') return res(200, service.mounts || []);
      if (url === 'https://k/drive/shared') return res(200, service.shared || []);
      if (url === 'https://k/drive/move') return service.reason ? res(409, { error: service.reason }) : res(200, { ok: true });
      return res(404);
    },
  } });
}
// (Every move first asks for the network folders, which stay where they are, and for the folders
// shared with people, whose sharing a move ends; a move made is then reported so tags follow it.)
const serviceCalls = (api) => api.calls('proxy.fetch').filter((c) => c.args[0] === 'projects' && !/\/drive\/(mounts|shares|tags\/moved)$/.test(c.args[1]));
const move = (api) => moveItem(api, createClient(api, O), '/Villa', '/Projets/Villa');

describe('moving shared folders', () => {
  it('leaves ordinary moves to the file server', async () => {
    const api = server(200);
    expect(await move(api)).toBe('/Projets/Villa');
    expect(serviceCalls(api)).toHaveLength(0);
  });
  it('asks konbi when the file server refuses', async () => {
    const api = server(403);
    expect(await move(api)).toBe('/Projets/Villa');
    expect(JSON.parse(serviceCalls(api)[0].args[2].body)).toEqual({ from: '/Villa', to: '/Projets/Villa' });
  });
  it('says why konbi refused, else keeps the first answer', async () => {
    await expect(move(server(400, { reason: 'inside shared' }))).rejects.toMatchObject({ code: 'shared_inside' });
    await expect(move(server(403, { reason: 'keeps name' }))).rejects.toMatchObject({ code: 'shared_name' });
    await expect(move(server(403, { reason: 'not shared' }))).rejects.toMatchObject({ code: 'forbidden' });
    await expect(move(server(403, null))).rejects.toMatchObject({ code: 'forbidden' });
  });
  it('names the shared folder in the way of a delete', async () => {
    const api = server(400, { shared: [{ name: 'Villa', path: '/Projets/Villa' }] });
    const remove = (path) => removeItem(api, createClient(api, O), { path, isDir: true });
    const err = await remove('/Projets').catch((e) => e);
    expect(err).toMatchObject({ code: 'shared_held', detail: 'Villa' });
    expect(errorText((k, v) => `${k} ${v?.name ?? ''}`, err)).toBe('error.shared_held Villa');
    await expect(remove('/Projets/Villa')).rejects.toMatchObject({ code: 'shared_delete' });
    await expect(remove('/Other')).rejects.toMatchObject({ code: 'rejected' });
  });
});
