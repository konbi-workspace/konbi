// Administration (M5): rooms and groups.
import { describe, expect, it } from 'vitest';
import { adminAccess, changes, groupProblem, interval, layoutStore, linkProblem, privilege, privilegedPrompt, roomProblem, slowOptions, step, why } from '../src/lib/admin.js';
import { sidebarTarget } from '../src/lib/links.js';
import { allRows, sidebar } from '../src/lib/rooms.js';
import { adminPath, parsePath } from '../src/lib/route.js';

describe('addresses', () => {
  it('names the list and what is edited beside it', () => {
    expect(parsePath(adminPath())).toEqual({ page: 'chat', view: 'admin', section: '' });
    expect(parsePath(adminPath('rooms'))).toEqual({ page: 'chat', view: 'admin', section: 'rooms' });
    expect(parsePath(adminPath('room', 'R1')).edit).toEqual({ what: 'room', id: 'R1' });
    expect(parsePath(adminPath('new-room', 'G1')).edit).toEqual({ what: 'new-room', id: 'G1' });
    expect(parsePath(adminPath('new-group')).edit).toEqual({ what: 'new-group', id: '' });
    expect(parsePath(adminPath('role', 'site-leads'))).toMatchObject({ section: 'roles', edit: { what: 'role', id: 'site-leads' } });
    expect(parsePath(adminPath('member', 'U1'))).toMatchObject({ section: 'members', edit: { what: 'member', id: 'U1' } });
    expect(parsePath(adminPath('removal'))).toMatchObject({ section: 'moderation', edit: { what: 'removal', id: '' } });
    expect(parsePath(adminPath('removal', 'U1', 'R1')).edit).toEqual({ what: 'removal', id: 'U1', room: 'R1' });
    expect(parsePath(adminPath('removal', undefined, 'R1')).edit).toEqual({ what: 'removal', id: '' });
  });
  it('shows the list for a panel that names nothing, or is unknown', () => {
    for (const path of ['admin/rooms/room', 'admin/rooms/other/1', 'admin/rooms/constructor', 'admin/other/room/R', 'admin/rooms/role/x', 'admin/roles/room/R']) expect(parsePath(path).edit).toBeUndefined();
  });
});

describe('administrator powers', () => {
  const viewer = { privilegedMode: { available: true, active: true, expiresAt: { toDate: () => new Date(5000) }, roleSelection: { availableRoles: ['admin'] } } };
  it('reads the viewer’s state', () => {
    expect(privilege(viewer)).toEqual({ available: true, active: true, until: 5000, roles: ['admin'] });
    expect(privilege(undefined)).toEqual({ available: false, active: false, until: null, roles: [] });
  });
  it('offers Administration to who has the right, or can turn it on', () => {
    expect(adminAccess({}, privilege(undefined))).toMatchObject({ offered: false, sections: [] });
    expect(adminAccess({}, { available: true })).toMatchObject({ offered: true, sections: [] });
    expect(adminAccess({ canManageServer: true }, {})).toMatchObject({ offered: true, sections: ['server', 'jobs'] });
  });
  it('opens the sections the rights allow', () => {
    expect(adminAccess({ canManageRooms: true }, {})).toMatchObject({ sections: ['rooms'], rooms: true, roles: false });
    expect(adminAccess({ canAssignRoles: true }, {})).toMatchObject({ sections: ['roles'], assignRoles: true, manageRoles: false });
    expect(adminAccess({ canManageNeighbors: true, canAdminViewSystem: true, canAdminViewAudit: true, canInviteUsers: true, canCreateBots: true }, {}).sections).toEqual(['bots', 'invites', 'server', 'system', 'events']);
    expect(adminAccess({ canAdminViewUsers: true, canModerateRooms: true, canAdminManageRoles: true }, {}).sections).toEqual(['roles', 'members', 'moderation']);
  });
  it('asks in the roles’ names', () => {
    expect(privilegedPrompt(['admin', 'moderator']).message).toContain('Administrator and Moderator');
    expect(privilegedPrompt([]).message).toContain('your administrator permissions');
  });
});

describe('forms', () => {
  it('hold a room’s name to 30 characters, however many bytes', () => {
    expect(roomProblem({ name: ' ' })).toMatch(/name/);
    expect(roomProblem({ name: '🙂'.repeat(30) })).toBeNull();
    expect(roomProblem({ name: 'a'.repeat(31) })).toMatch(/30/);
  });
  it('hold a group’s texts to Chatto’s bytes', () => {
    expect(groupProblem({ name: 'é'.repeat(40), description: '' })).toBeNull();
    expect(groupProblem({ name: 'é'.repeat(41), description: '' })).toMatch(/name/);
    expect(groupProblem({ name: 'a', description: 'a'.repeat(501) })).toMatch(/description/);
  });
  it('take web addresses and server paths for a link', () => {
    for (const url of ['https://konbi.cc/x', 'http://a.b', '/chat/-']) expect(linkProblem({ label: 'a', url })).toBeNull();
    for (const url of ['', 'konbi.cc', '//konbi.cc', 'javascript:alert(1)', 'data:text/html,x']) expect(linkProblem({ label: 'a', url })).toMatch(/address/);
    expect(linkProblem({ label: ' ', url: '/x' })).toMatch(/name/);
  });
  it('say a refusal in a sentence', () => {
    expect(why('Not saved.', { rawMessage: 'name taken' })).toBe('Not saved. Name taken.');
    expect([why('Not saved.', { rawMessage: 'Why?' }), why('Not saved.', new Error('x'))]).toEqual(['Not saved. Why?', 'Not saved.']);
  });
  it('send only what changed', () => {
    expect(changes({ name: 'a', universal: false, slow: '0' }, { name: ' a ', universal: true, slow: '0' })).toEqual({ universal: true });
  });
  it('offer Chatto’s waits and a room’s own', () => {
    expect([interval(0), interval(1), interval(90), interval(120), interval(7200)]).toEqual(['Off', '1 second', '90 seconds', '2 minutes', '2 hours']);
    const options = slowOptions(45).map((o) => o.value);
    expect(options.indexOf('45')).toBe(options.indexOf('30') + 1);
  });
});

describe('order', () => {
  const list = ['a', 'b', 'c'];
  it('moves one place, before the right neighbour', () => {
    expect([step(list, 1, -1), step(list, 0, 1), step(list, 1, 1)]).toEqual([{ before: 'a' }, { before: 'c' }, { before: undefined }]);
  });
  it('stops at the edges', () => {
    expect([step(list, 0, -1), step(list, 2, 1), step(list, -1, 1)]).toEqual([null, null, null]);
  });
});

describe('the layout’s list', () => {
  it('reads again after a change, also a refused one, and keeps the list when a read fails', async () => {
    let groups = [{ id: 'G1' }];
    let fail = false;
    const store = layoutStore({ groups: async () => { if (fail) throw new Error('no'); return groups; } });
    await store.refresh();
    expect(store.get()).toEqual({ groups, error: false });
    groups = [{ id: 'G2' }];
    await expect(store.run(async () => { throw new Error('refused'); })).rejects.toThrow('refused');
    expect(store.get().groups).toEqual(groups);
    fail = true;
    await store.refresh();
    expect(store.get()).toEqual({ groups, error: true });
  });
  it('lets a later read win', async () => {
    const answers = [];
    const store = layoutStore({ groups: () => new Promise((r) => answers.push(r)) });
    const first = store.refresh();
    const second = store.refresh();
    answers[1](['new']); answers[0](['old']);
    await Promise.all([first, second]);
    expect(store.get().groups).toEqual(['new']);
  });
});

describe('links in the menu', () => {
  const room = { id: 'R1', name: 'general', viewerIsMember: true, type: 1 };
  const link = { type: 'link', link: { id: 'L1', label: 'Handbook', url: 'https://konbi.cc' } };
  const groups = [{ id: 'G', name: 'Lobby', roomIds: ['R1'], items: [link, { type: 'room', roomId: 'R1' }] }, { id: 'H', name: 'Links', roomIds: [], items: [{ type: 'link', link: { id: 'L2', label: 'Wiki', url: '/w' } }] }];
  it('keep their place among the rooms, and a group of links shows', () => {
    const side = sidebar({ rooms: [room], groups });
    expect(side.groups.map((g) => [g.name, g.entries.map((e) => e.name)])).toEqual([['Lobby', ['Handbook', 'general']], ['Links', ['Wiki']]]);
    expect(allRows(side).map((r) => r.name)).toEqual(['general']);
  });
  it('are found by name', () => {
    expect(sidebar({ rooms: [room], groups, query: 'wik' }).groups.map((g) => g.name)).toEqual(['Links']);
  });
  const web = 'https://chat.konbi.cc';
  it('open Chat’s own places in the app, and the rest outside', () => {
    expect(sidebarTarget('/chat/-/Rabcdefghijklmn', web)).toEqual({ app: 'r/Rabcdefghijklmn' });
    expect(sidebarTarget(`${web}/chat/-/Rabcdefghijklmn/m/Eabcdefghijklmn`, web)).toEqual({ app: 'r/Rabcdefghijklmn/m/Eabcdefghijklmn' });
    expect(sidebarTarget('/help', web)).toEqual({ external: `${web}/help` });
    expect(sidebarTarget('https://konbi.cc', web)).toEqual({ external: 'https://konbi.cc/' });
    expect([sidebarTarget('/help', null), sidebarTarget('javascript:alert(1)', web)]).toEqual([null, null]);
  });
});
