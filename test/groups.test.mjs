// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import { GroupsView } from '../src/ui/groups.js';

const en = JSON.parse(readFileSync('manifest.json', 'utf8')).locales.en;
const t = (key, values = {}) => (en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => values[k]);
const api = { i18n: { t }, toast: { success: vi.fn(), error: vi.fn() } };
const group = (id, name, more = {}) => ({ id, name, members: 0, uids: [], mail: '', aliases: [], system: false, protected: false, team: false, ...more });
const PEOPLE = [{ uid: 'ada', name: 'Ada', mail: 'ada@x.test', state: 'active' }, { uid: 'bo', name: 'Bo', mail: 'bo@x.test', state: 'active' }, { uid: 'cy', name: 'Cy', mail: 'cy@x.test', state: 'disabled' }];

function service(groups) {
  return { groups: vi.fn(async () => groups), people: vi.fn(async () => PEOPLE), createGroup: vi.fn(async () => groups), changeGroup: vi.fn(async () => groups),
    deleteGroup: vi.fn(async () => groups), setMembers: vi.fn(async () => groups) };
}
const open = async (svc, name) => {
  render(h(GroupsView, { api, svc, narrow: false }));
  fireEvent.click(await screen.findByText(name));
};
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

afterEach(cleanup);

describe('Groups', () => {
  it('adds the people picked, never a disabled one', async () => {
    const svc = service([group(7, 'Sales', { uids: ['ada'], members: 1 })]);
    await open(svc, 'Sales');
    expect(screen.queryByLabelText('Cy')).toBeNull();
    fireEvent.click(screen.getByLabelText('Bo'));
    press('Add selected (1)');
    await waitFor(() => expect(svc.setMembers).toHaveBeenCalledWith(7, { add: ['bo'] }));
    press('Remove');
    await waitFor(() => expect(svc.setMembers).toHaveBeenCalledWith(7, { remove: ['ada'] }));
  });

  it('deletes only once the name is typed', async () => {
    const svc = service([group(7, 'Sales')]);
    await open(svc, 'Sales');
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    const button = screen.getByRole('button', { name: 'Delete group' });
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Type the group's name to confirm"), { target: { value: 'Sales' } });
    fireEvent.click(button);
    await waitFor(() => expect(svc.deleteGroup).toHaveBeenCalledWith(7, 'Sales'));
  });

  it('offers a built-in group no rename, delete or address', async () => {
    await open(service([group(2, 'files', { protected: true })]), 'Files');
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByText('Built in')).toBeTruthy();
  });

  it("leaves the team's main address alone", async () => {
    const svc = service([group(3, 'crew', { protected: true, team: true, mail: 'crew@x.test' })]);
    await open(svc, 'crew');
    expect(screen.queryByRole('tab', { name: 'Settings' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Addresses' }));
    press('Save');
    await waitFor(() => expect(svc.changeGroup).toHaveBeenCalledWith(3, { aliases: [] }));
  });

  it('has a text for every key the screens ask for', () => {
    const asked = readdirSync('src/ui').flatMap((f) => [...readFileSync(`src/ui/${f}`, 'utf8').matchAll(/\bt\('([a-z]+\.[A-Za-z0-9_. ]+)'/g)].map((m) => m[1]));
    expect(asked.filter((k) => !(k in en))).toEqual([]);
  });
});
