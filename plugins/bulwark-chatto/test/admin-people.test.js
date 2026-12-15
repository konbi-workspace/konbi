// Administration (M5): roles, members, permissions and suspensions.
import { describe, expect, it } from 'vitest';
import { MEMBER_PAGE, memberStore, removalProblem, reorder, roleProblem, sortRoles, subject, suspension, verdict } from '../src/lib/admin-people.js';
import { choices, inherited, permissionGroups, permissionLabel, places, stateOf, target } from '../src/lib/permissions.js';

const role = (name, position, isSystem = false) => ({ name, position, isSystem, displayName: name.toUpperCase() });
const ROLES = [role('everyone', 0, true), role('a', 1), role('b', 2), role('c', 3), role('moderator', 100, true), role('owner', 1000, true)];

describe('roles', () => {
  it('are listed from owner to everyone', () => {
    expect(sortRoles(ROLES).map((r) => r.name)).toEqual(['owner', 'moderator', 'c', 'b', 'a', 'everyone']);
  });
  it('move among the custom ones, sent lowest first', () => {
    expect(reorder(ROLES, 'b', -1)).toEqual(['a', 'c', 'b']);
    expect(reorder(ROLES, 'b', 1)).toEqual(['b', 'a', 'c']);
    expect([reorder(ROLES, 'c', -1), reorder(ROLES, 'a', 1), reorder(ROLES, 'owner', 1)]).toEqual([null, null, null]);
  });
  it('take Chatto’s handles', () => {
    const rest = { displayName: 'Site leads', description: '' };
    for (const name of ['a', 'site-leads', 'a'.repeat(32), 'b2']) expect(roleProblem({ name, ...rest }, true)).toBeNull();
    for (const name of ['', '2b', 'a-', 'Site', 'a b', 'a'.repeat(33)]) expect(roleProblem({ name, ...rest }, true)).toMatch(/handle/);
    expect(roleProblem({ name: 'Old Name', ...rest }, false)).toBeNull();
    expect(roleProblem({ name: 'a', displayName: ' ', description: '' }, true)).toMatch(/name/);
    expect(roleProblem({ name: 'a', displayName: 'é'.repeat(41), description: '' }, true)).toMatch(/long/);
  });
});

describe('why someone may', () => {
  it('names who decided', () => {
    expect([subject(''), subject('U1', ROLES, 'U1')]).toEqual(['Set for this person', 'Set for this person']);
    expect(subject('@dm-policy')).toMatch(/Direct messages/);
    expect(subject('b', ROLES)).toBe('B');
    expect(subject('everyone')).toBe('Everyone');
    expect(verdict({ state: 'allow', by: 'b', level: 'the room' }, ROLES)).toBe('B, for the room');
    expect(verdict({ state: 'none' })).toBe('Not given by any role');
    expect(verdict({ state: 'deny', by: '@privileged-mode', level: 'the whole server' })).toBe('Administrator powers are off');
    expect(verdict({ state: 'allow', by: 'everyone', level: null, through: 'message.post' })).toBe('Everyone, for the whole server, as part of “Post messages”');
  });
});

describe('the permission editor', () => {
  const matrix = {
    applicablePermissions: ['message.post', 'room.join', 'server.manage', 'new.thing'],
    scopes: [{ id: 'server', kind: 'SERVER', label: 'Server' }, { id: 'group:G', kind: 'GROUP', label: 'Lobby' }, { id: 'R', kind: 'ROOM', label: 'general' }],
    cells: [
      { permission: 'message.post', scopeId: 'server', override: 'ALLOW', effective: 'ALLOW' },
      { permission: 'room.join', scopeId: 'server', override: 'NONE', effective: 'NONE', allowPermitted: false },
      { permission: 'server.manage', scopeId: 'server', override: 'NONE', effective: 'DENY' },
      { permission: 'new.thing', scopeId: 'server', override: 'NONE', effective: 'NONE' },
      { permission: 'message.post', scopeId: 'R', override: 'NONE', effective: 'ALLOW' },
    ],
  };
  it('lists what applies at a place, by category', () => {
    expect(permissionGroups(matrix, 'server').map((g) => [g.title, g.rows.map((r) => r.permission)])).toEqual(
      [['Server', ['server.manage']], ['Rooms', ['room.join']], ['Messages', ['message.post']], ['Other', ['new.thing']]]);
    expect(permissionGroups(matrix, 'R').flatMap((g) => g.rows.map((r) => r.permission))).toEqual(['message.post']);
  });
  it('finds by name or identifier, and keeps an unknown one’s identifier as its name', () => {
    expect(permissionGroups(matrix, 'server', 'JOIN')).toHaveLength(1);
    expect(permissionGroups(matrix, 'server', 'message.po')[0].rows[0].label).toBe('Post messages');
    expect(permissionLabel('new.thing')).toBe('new.thing');
  });
  it('names the places and sends their plain ids', () => {
    expect(places(matrix).map((p) => p.label)).toEqual(['The whole server', 'Group: Lobby', 'Room: #general']);
    expect(matrix.scopes.map(target)).toEqual([{ tier: 'server' }, { tier: 'group', groupId: 'G' }, { tier: 'room', roomId: 'R' }]);
    expect([target({ id: 'room:R', kind: 'ROOM' }), target({ id: 'dm', kind: 'DM' })]).toEqual([{ tier: 'room', roomId: 'R' }, { tier: 'dm' }]);
  });
  it('offers Allow only where it may be granted, or is set', () => {
    expect(choices({ mayAllow: false, override: 'NONE' }).map((c) => c.value)).toEqual(['neutral', 'deny']);
    expect(choices({ mayAllow: false, override: 'ALLOW' }).map((c) => c.value)).toContain('allow');
    expect([stateOf('ALLOW'), stateOf('DENY'), stateOf('NONE')]).toEqual(['allow', 'deny', 'neutral']);
  });
  it('says what an unset row comes to', () => {
    expect(inherited({ override: 'NONE', effective: 'ALLOW' }, 'role')).toBe('Allowed from a wider place');
    expect(inherited({ override: 'NONE', effective: 'DENY' }, 'person')).toMatch(/by a role/);
    expect([inherited({ override: 'ALLOW', effective: 'ALLOW' }, 'role'), inherited({ override: 'NONE', effective: 'NONE' }, 'role')]).toEqual([null, null]);
  });
});

describe('removing someone from a room', () => {
  it('needs a person, a room and a reason', () => {
    const all = { person: {}, room: {}, reason: 'spam' };
    expect(removalProblem(all)).toBeNull();
    expect([removalProblem({ ...all, person: null }), removalProblem({ ...all, room: undefined }), removalProblem({ ...all, reason: ' ' })].every(Boolean)).toBe(true);
    expect(removalProblem({ ...all, reason: 'a'.repeat(1001) })).toMatch(/long/);
  });
  it('keeps them out as chosen', () => {
    expect([suspension('none'), suspension('indefinite')]).toEqual([{ kind: 'none' }, { kind: 'indefinite' }]);
    expect(suspension('7', 0)).toEqual({ kind: 'until', expiresAt: '1970-01-08T00:00:00.000Z' });
  });
});

describe('the member list', () => {
  const accounts = Array.from({ length: 120 }, (_, i) => ({ id: `U${i}` }));
  const api = (calls) => ({ list: async (query, offset, limit) => { calls.push([query, offset, limit]); const members = accounts.slice(offset, offset + limit); return { members, total: accounts.length, more: offset + limit < accounts.length }; } });
  it('shows a page, then more, and reads as many again', async () => {
    const calls = [];
    const store = memberStore(api(calls));
    await store.refresh();
    expect(store.get().found.members).toHaveLength(MEMBER_PAGE);
    await store.more();
    expect(store.get().found).toMatchObject({ total: 120, more: true });
    expect(store.get().found.members).toHaveLength(100);
    calls.length = 0;
    await store.refresh();
    expect(calls).toEqual([['', 0, 50], ['', 50, 50]]);
  });
  it('starts over for a search', async () => {
    const calls = [];
    const store = memberStore(api(calls));
    await store.more();
    calls.length = 0;
    await store.search(' li ');
    expect([store.query(), calls]).toEqual(['li', [['li', 0, 50]]]);
  });
});
