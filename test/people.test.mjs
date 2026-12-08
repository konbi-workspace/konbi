// @vitest-environment jsdom
// Folders shared with people (SPEC F34): the service client, the question before a move or delete
// ends a share, and the dialog's one-click sharing.
import { afterEach, describe, expect, it } from 'vitest';
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { fakeApi } from '../test-utils/fake-api.mjs';
import { createClient } from '../src/lib/client.js';
import { moveItem, removeItem } from '../src/lib/shared.js';
import { reasonText, sharedInside } from '../src/lib/sharing.js';
import { parseRoute } from '../src/lib/routes.js';
import { PeopleDialog } from '../src/ui/people-dialog.js';

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
afterEach(cleanup);
const res = (status, body = {}) => ({ status, ok: status < 300, headers: {}, body: JSON.stringify(body) });

const OWNED = { id: 'aaaaaaaaaaaa', path: '/Plan', name: 'Plan', lost: false, members: [{ type: 'user', id: 'bob', name: 'Bob B', right: 'rw', share: false, by: 'alice' }] };
const CARL = { type: 'user', id: 'carol', name: 'Carol C' };

/** konbi's service with `owned` shares; the calls it gets are in `calls`. */
function server({ owned = [OWNED], people = [CARL], files = 200, confirm = true } = {}) {
  const calls = [];
  const api = fakeApi({
    translations: manifest.locales,
    handlers: {
      'ui.confirm': async () => confirm,
      'proxy.accounts': async () => [{ credentialId: 'projects', connected: true, origin: 'https://k/' }],
      'proxy.fetch': async (credential, url, init) => {
        if (credential !== 'projects') return res(files);
        const path = url.replace('https://k', '');
        calls.push(`${init.method} ${path}${init.body ? ' ' + init.body : ''}`);
        if (path === '/drive/mounts') return res(200, []);
        if (path === '/drive/shares') return init.method === 'POST' ? res(201, { id: 'bbbbbbbbbbbb' }) : res(200, { owned, received: [] });
        if (path.startsWith('/drive/shares/people')) return res(200, people);
        if (path.startsWith('/drive/shares/')) return res(200, { id: 'aaaaaaaaaaaa' });
        return res(404);
      },
    },
  });
  return { api, calls };
}

describe('sharing with people: the route and the texts', () => {
  it('has its own page', () => { expect(parseRoute('~people')).toEqual({ kind: 'people' }); });
  it('says why the service refused', () => {
    const t = (k) => k;
    expect(reasonText(t, 'no such person')).toBe('people.error.person');
    expect(reasonText(t, 'whatever')).toBe('people.error.other');
  });
});

describe('moving or deleting a folder I share', () => {
  it('asks first, naming nothing it does not share', async () => {
    const { api } = server();
    expect(await sharedInside(api, '/Plan')).toHaveLength(1);
    expect(await sharedInside(api, '/Plan/Sub')).toHaveLength(0);
    expect((await sharedInside(server({ owned: [{ ...OWNED, path: '/Work/Plan' }] }).api, '/Work'))).toHaveLength(1);   // a folder holding it
    expect(await sharedInside(api, '/Plans')).toHaveLength(0);
    expect(await sharedInside(api, '/Other')).toHaveLength(0);
  });
  it('goes on when I agree and stops when I do not', async () => {
    const yes = server();
    expect(await moveItem(yes.api, createClient(yes.api, 'https://f'), '/Plan', '/Work/Plan')).toBe('/Work/Plan');
    expect(yes.api.calls('ui.confirm')).toHaveLength(1);
    const no = server({ confirm: false });
    await expect(moveItem(no.api, createClient(no.api, 'https://f'), '/Plan', '/Work/Plan')).rejects.toMatchObject({ code: 'cancelled' });
    await expect(removeItem(no.api, createClient(no.api, 'https://f'), { path: '/Plan', isDir: true })).rejects.toMatchObject({ code: 'cancelled' });
    expect(no.calls.filter((c) => c.startsWith('POST'))).toEqual([]);
  });
  it('does not ask about what is not shared, nor when the share is already paused', async () => {
    const { api } = server({ owned: [{ ...OWNED, lost: true }] });
    expect(await moveItem(api, createClient(api, 'https://f'), '/Plan', '/X')).toBe('/X');
    expect(api.calls('ui.confirm')).toHaveLength(0);
  });
  it('leaves the file server alone without the service', async () => {
    const api = fakeApi({ handlers: { 'proxy.accounts': async () => [], 'proxy.fetch': async () => res(200) } });
    expect(await sharedInside(api, '/Plan')).toEqual([]);
  });
});

describe('the dialog', () => {
  const open = async (opts, props = { path: '/Plan', name: 'Plan' }) => {
    const s = server(opts);
    render(React.createElement(PeopleDialog, { api: s.api, onResult: () => {}, ...props }));
    await waitFor(() => expect(screen.queryByText('Bob B')).not.toBeNull());
    return s;
  };
  it('shows who has the folder and gives it to a person in one click, with the chosen right', async () => {
    const { calls } = await open();
    await waitFor(() => expect(screen.queryByText('Carol C')).not.toBeNull());
    fireEvent.click(screen.getByRole('radio', { name: 'Can read' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Share with Carol C' })); });
    expect(calls).toContain('POST /drive/shares/aaaaaaaaaaaa {"members":[{"type":"user","id":"carol","right":"r","share":false}]}');
  });
  it('starts a share for a folder nobody has yet', async () => {
    const s = server({ owned: [], people: [CARL] });
    render(React.createElement(PeopleDialog, { api: s.api, onResult: () => {}, path: '/Plan', name: 'Plan' }));
    await waitFor(() => expect(screen.queryByText('Carol C')).not.toBeNull());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Share with Carol C' })); });
    expect(s.calls.some((c) => c.startsWith('POST /drive/shares {"path":"/Plan"'))).toBe(true);
  });
  it('takes a person away', async () => {
    const { calls } = await open();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Stop sharing with Bob B' })); });
    expect(calls).toContain('DELETE /drive/shares/aaaaaaaaaaaa?member=user%3Abob');
  });
});
