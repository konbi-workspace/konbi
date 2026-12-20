// Members, profiles, pins, notices and invitations (M3).
import { describe, expect, it } from 'vitest';
import { roomRules } from '../src/lib/actions.js';
import { inviteAll, untilLabel } from '../src/lib/invites.js';
import { dismissals, MAX_NOTICE, noticeActions, noticeView } from '../src/lib/notice.js';
import { localTime, memberGroups } from '../src/lib/people.js';
import { pinPath, pinRows, pinsSeen } from '../src/lib/pins.js';
import { panelPath, parsePath, plainPath } from '../src/lib/route.js';
import { sidebar } from '../src/lib/rooms.js';

const memory = (values = {}) => ({ values, get: async (k) => values[k] ?? null, set: async (k, v) => { values[k] = v; } });

describe('members', () => {
  const m = (login, presenceStatus, extra = {}) => ({ id: login, login, displayName: login.toUpperCase(), presenceStatus, ...extra });
  it('are online, bots or offline, each by name', () => {
    const groups = memberGroups([m('zed', 1), m('amy', 3), m('off', 5), m('gone', 1, { deleted: true }), m('helper', 0, { bot: { ownerUserId: 'amy' } }), m('quiet', 0)]);
    expect(groups.map((g) => [g.id, g.members.map((x) => x.login)])).toEqual([['online', ['amy', 'zed']], ['bots', ['helper']], ['offline', ['off', 'quiet']]]);
  });
  it('go by their presence as it is now, and can be searched', () => {
    const members = [m('zed', 5), m('amy', 1)];
    expect(memberGroups(members, { presence: () => 1 }).map((g) => g.id)).toEqual(['online']);
    expect(memberGroups(members, { query: '@AM' })[0].members).toHaveLength(1);
    expect(memberGroups(members, { query: 'nobody' })).toEqual([]);
  });
  it('show their local time only with a zone they share', () => {
    const noon = new Date('2026-11-28T12:00:00Z');
    expect(localTime('Europe/Paris', noon, 'en-GB')).toBe('13:00');
    expect([localTime(null, noon), localTime('Nowhere/At_all', noon)]).toEqual([null, null]);
  });
});

describe('pins', () => {
  it('are rows that lead to the message, in its thread when it is in one', () => {
    const rows = pinRows([{ message: { id: 'E1', actorId: 'U', body: 'one', attachments: [] } }, { message: { id: 'E2', actorId: 'U', threadRootEventId: 'T', attachments: [{}] } }, {}]);
    expect(rows.map((r) => [r.id, r.threadId, r.files])).toEqual([['E1', null, 0], ['E2', 'T', 1]]);
    expect(rows.map((r) => pinPath('r/R', r))).toEqual(['r/R/m/E1', 'r/R/t/T/m/E2']);
  });
  it('remember what was seen across visits', async () => {
    const storage = memory();
    const frame = () => { const map = new Map(); return { localStorage: { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) } }; };
    const first = frame();
    const seen = pinsSeen(storage, { viewerId: 'U', scope: first });
    await seen.restore('R');
    first.localStorage.setItem(Object.keys(storage.values)[0] ?? 'unset', 'x');
    const { roomPinsSeenStorageKey } = await import('@chatto/client/room/pins');
    first.localStorage.setItem(roomPinsSeenStorageKey('konbi', 'U', 'R'), 'marker');
    seen.save('R');
    await Promise.resolve();
    const next = frame();
    await pinsSeen(storage, { viewerId: 'U', scope: next }).restore('R');
    expect(next.localStorage.getItem(roomPinsSeenStorageKey('konbi', 'U', 'R'))).toBe('marker');
  });
});

describe('room notices', () => {
  const current = { body: 'Read this', version: 'v1' };
  it('show only with text', () => {
    expect(noticeView({ body: '', version: 'v2' })).toBeNull();
    expect(noticeView({ body: 'hi', version: 'v1', publicationId: 'p1' })).toMatchObject({ body: 'hi', publication: 'p1', at: null });
  });
  it('can be saved once changed, within the server’s length', () => {
    expect(noticeActions('Read this', current)).toEqual({ update: false, announce: false, clear: true });
    expect(noticeActions('Read that', current)).toEqual({ update: true, announce: true, clear: true });
    expect(noticeActions('first', null)).toEqual({ update: false, announce: true, clear: false });
    expect(noticeActions('  ', current).announce).toBe(false);
    expect(noticeActions('🙂'.repeat(MAX_NOTICE), null).announce).toBe(true);
    expect(noticeActions('a'.repeat(MAX_NOTICE + 1), null).announce).toBe(false);
  });
  it('stay dismissed until announced again', async () => {
    const storage = memory();
    const first = dismissals(storage, 'U');
    expect(first.get('R')).toBeUndefined();
    await first.read('R');
    expect(first.get('R')).toBeNull();
    first.dismiss('R', 'p1');
    const next = dismissals(storage, 'U');
    await next.read('R');
    expect(next.get('R')).toBe('p1');
  });
});

describe('invitations', () => {
  it('are sent one by one; what failed stays', async () => {
    const result = await inviteAll([{ id: 'a' }, { id: 'b' }], async (id) => { if (id === 'b') throw new Error('no'); });
    expect(result).toEqual({ sent: 1, failed: [{ id: 'b' }] });
    expect(untilLabel(new Date('2026-12-05T10:00:00Z'), 'en-GB')).toBe('until 5 December');
    expect(untilLabel(undefined)).toBe('');
  });
  it('list the room in its group, marked, until answered', () => {
    const room = { id: 'R', name: 'secret', type: 1, viewerIsMember: false, viewerInvitation: { id: 'I' } };
    const side = sidebar({ rooms: [room, { id: 'X', name: 'other', type: 1, viewerIsMember: false }], groups: [{ id: 'G', name: 'Lobby', roomIds: ['R', 'X'] }] });
    expect(side.groups[0].rows).toEqual([expect.objectContaining({ id: 'R', invited: true })]);
  });
  it('and a room’s rules say who may invite, pin and write its notice', () => {
    const rules = roomRules({ room: { id: 'R', name: 'a', kind: 1 }, viewerState: { permissions: [{ permission: 'message.pin', granted: true }] } });
    expect(rules).toMatchObject({ may: expect.objectContaining({ pin: true }), invite: false, editNotice: false });
  });
});

describe('panels', () => {
  const row = { id: 'R', kind: 'room', members: [] };
  it('have addresses beside their room', () => {
    expect(parsePath(panelPath(row, 'pins'))).toMatchObject({ kind: 'r', id: 'R', panel: 'pins' });
    expect(parsePath(panelPath(row, 'who', 'U'))).toMatchObject({ panel: 'who', who: 'U' });
    expect(parsePath('r/R/m/E/pins')).toMatchObject({ message: 'E', panel: 'pins' });
    expect(parsePath('r/R/who').panel).toBeUndefined();
    expect(parsePath('r/R/nonsense').panel).toBeUndefined();
  });
  it('are not where one was', () => {
    for (const path of ['r/R', 'r/R/pins', 'r/R/m/E', 'r/R/m/E/pins', 'r/R/who/U', 'r/R/invite']) expect(plainPath(path)).toBe('r/R');
    expect(plainPath('r/R/t/T/m/E')).toBe('r/R/t/T');
  });
});
