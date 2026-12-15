import { describe, expect, it } from 'vitest';
import { DM, allRows, direct, matching, presenceName, sidebar } from '../src/lib/rooms.js';
import { parsePath, pathFor, rowFor } from '../src/lib/route.js';
import { otherRelease } from '../src/lib/version.js';

const me = { id: 'U1', displayName: 'Alice Martin', login: 'alice' };
const bruno = { id: 'U2', displayName: 'Bruno Keller', login: 'bruno' };
const chloe = { id: 'U3', displayName: '', login: 'chloe' };
const room = (id, name, more = {}) => ({ id, name, type: 1, viewerIsMember: true, members: [], ...more });
const dm = (id, members, more = {}) => ({ id, name: '', type: DM, viewerIsMember: true, members, hasMessageHistory: true, ...more });
const rooms = [
  room('R1', 'general'), room('R2', 'announcements'), room('R3', 'zeta'), room('R4', 'secret', { viewerIsMember: false }),
  dm('D1', [me, bruno], { lastMessageAt: '2026-01-01T10:00:00Z' }), dm('D2', [me, bruno, chloe], { lastMessageAt: '2026-01-02T10:00:00Z' }),
  dm('D3', [me]), dm('D4', [me, chloe], { hasMessageHistory: false }),
];
const groups = [{ id: 'G1', name: 'Lobby', roomIds: ['R2', 'R1', 'R4', 'gone'] }, { id: 'G2', name: 'Empty', roomIds: [] }];
const names = (rows) => rows.map((r) => r.name);

describe('rooms to browse', () => {
  const list = [room('R1', 'general', { description: 'Talk' }), room('R2', 'closed', { viewerIsMember: false, viewerCanJoinRoom: false }), room('R3', 'garden', { viewerIsMember: false, viewerCanJoinRoom: true }), dm('D1', [me, bruno])];
  it('are those joined or open to join, by name, never direct messages', () => {
    expect(names(matching(list))).toEqual(['garden', 'general']);
    expect([names(matching(list, '#gar')), names(matching(list, 'talk'))]).toEqual([['garden'], ['general']]);
  });
});

describe('the menu', () => {
  const side = sidebar({ rooms, groups, viewerId: 'U1', unread: (id) => id === 'R1', counts: { D1: 5 }, important: { D1: 2 } });

  it('lists the rooms the person is in, by group in the server’s order, then the rest', () => {
    expect(side.groups.map((g) => [g.name, names(g.rows)])).toEqual([['Lobby', ['announcements', 'general']], ['Rooms', ['zeta']]]);
  });
  it('names direct messages after the others, newest first, and leaves unwritten ones out', () => {
    expect(names(side.direct)).toEqual(['Bruno, chloe', 'Bruno Keller', 'Notes to self']);
  });
  it('marks unread rooms and counts what asks for attention apart from the rest', () => {
    const row = (id) => allRows(side).find((r) => r.id === id);
    expect([row('R1').unread, row('R1').important, row('R2').unread, row('D1').unread, row('D1').important, row('D1').others]).toEqual([true, 0, false, true, 2, 3]);
  });
  it('narrows to a name, whatever its case', () => {
    const found = sidebar({ rooms, groups, viewerId: 'U1', query: ' GEN ' });
    expect([names(found.groups.flatMap((g) => g.rows)), found.direct]).toEqual([['general'], []]);
  });
  it('knows a direct message with oneself', () => {
    expect(direct(dm('D3', [me]), 'U1')).toEqual({ people: [me], name: 'Notes to self' });
  });
  it('names presence', () => expect([1, 2, 3, 4, 0].map(presenceName)).toEqual(['online', 'away', 'busy', 'offline', undefined]));
});

describe('addresses', () => {
  const rows = allRows(sidebar({ rooms, groups, viewerId: 'U1' }));
  const row = (id) => rows.find((r) => r.id === id);

  it('go by room, or by person for a conversation with one', () => {
    expect([pathFor(row('R1')), pathFor(row('D2')), pathFor(row('D1'))]).toEqual(['r/R1', 'r/D2', 'dm/U2']);
    expect(rowFor(parsePath('dm/U2'), rows)?.id).toBe('D1');
    expect(rowFor(parsePath('/r/R1'), rows)?.id).toBe('R1');
    expect(rowFor(parsePath('r/R4'), rows)).toBeUndefined();
  });
  it('name a message to show, in a room or a thread', () => {
    expect(parsePath('r/R1/m/E2')).toEqual({ page: 'chat', kind: 'r', id: 'R1', message: 'E2' });
    expect(parsePath('r/R1/t/E1/m/E2')).toEqual({ page: 'chat', kind: 'r', id: 'R1', thread: 'E1', message: 'E2' });
    expect(parsePath('dm/U2/t/E1')).toEqual({ page: 'chat', kind: 'dm', id: 'U2', thread: 'E1' });
  });
  it('lead to the design reference and the test page', () => {
    expect([parsePath('design').page, parsePath('proof').page, parsePath('').page, parsePath('nonsense/x').page]).toEqual(['design', 'proof', 'chat', 'chat']);
  });
});

describe('the server’s version', () => {
  it('differs only when it is known and of another release', () => {
    expect(['0.6.0', 'v0.6.3', '0.7.0', '1.6.0', '', 'dev', undefined].map(otherRelease)).toEqual([false, false, true, true, false, false, false]);
  });
});
