// Search, the quick switcher and "next unread" (M3).
import { describe, expect, it } from 'vitest';
import { MessageSearchOrder, MessageSearchState } from '@chatto/client/api/messageSearch';
import { NotificationAttentionLevel as Level } from '@chatto/client/api/notifications';
import { nextUnread } from '../src/lib/next.js';
import { parsePath } from '../src/lib/route.js';
import { availability, resultRow, searchRequest } from '../src/lib/search.js';
import { catalogue, MOST_RECENT, ranked, recents, score } from '../src/lib/switcher.js';

describe('search', () => {
  it('is ready, off, being prepared or unavailable', () => {
    const S = MessageSearchState;
    expect([S.READY, S.DEGRADED, S.DISABLED, S.INDEXING, S.STARTING, S.UNAVAILABLE, S.UNSPECIFIED].map(availability))
      .toEqual(['ready', 'ready', 'off', 'preparing', 'preparing', 'unavailable', 'unavailable']);
  });
  it('asks with words and filters; the last day is included', () => {
    const { request } = searchRequest({ text: ' "the plan" ', roomId: 'R', authorId: 'U', since: '2026-11-01', until: '2026-11-02', files: true, order: 'newest' });
    expect(request).toMatchObject({ roomId: 'R', authorId: 'U', order: MessageSearchOrder.NEWEST, cursor: null });
    expect(request.query).toBe(`"the plan" after:${new Date(2026, 10, 1).toISOString()} before:${new Date(2026, 10, 3).toISOString()} has:attachment`);
  });
  it('asks for a filter alone, and for nothing when nothing is chosen', () => {
    expect(searchRequest({ roomId: 'R' }).request).toMatchObject({ query: '', roomId: 'R' });
    expect(searchRequest({ text: '  ' })).toEqual({});
  });
  it('says what can’t be asked', () => {
    expect(searchRequest({ text: '?!' }).problem).toMatch(/letters/);
    expect(searchRequest({ text: 'a "b' }).problem).toMatch(/quotation/);
    expect(searchRequest({ since: '2026-11-03', until: '2026-11-01' }).problem).toMatch(/after the last/);
  });
  it('lists what it finds, each leading to its message', () => {
    const row = resultRow({ id: 'E', roomId: 'R', roomName: 'general', body: '**hi**\nthere', attachmentCount: 0, threadRootEventId: 'T', createdAt: '2026-11-28T10:00:00Z' });
    expect(row).toMatchObject({ text: 'hi there', room: '#general', inThread: true, path: 'r/R/t/T/m/E' });
    expect(resultRow({ id: 'E', roomId: 'D', roomName: null, body: '', attachmentCount: 2 }, () => 'Bruno')).toMatchObject({ text: '2 files', room: 'Bruno', path: 'r/D/m/E' });
  });
  it('has an address without what is searched for', () => {
    expect(parsePath('search')).toEqual({ page: 'chat', view: 'search' });
    expect(parsePath('search/in/R')).toMatchObject({ view: 'search', room: 'R' });
  });
});

describe('the quick switcher', () => {
  const items = catalogue({
    rows: [{ id: '1', kind: 'room', name: 'general', members: [] }, { id: '2', kind: 'room', name: 'design', members: [], description: 'general ideas' },
      { id: '3', kind: 'dm', name: 'Bruno Berg', members: [{ login: 'bruno' }] }],
    people: [{ id: 'U', login: 'gina', displayName: 'Gina' }],
  });
  const labels = (sections) => sections.map((s) => [s.label, s.items.map((i) => i.label)]);
  it('ranks a name above the middle of one, and above a detail', () => {
    expect([score('general', 'general'), score('general', 'gen'), score('team-general', 'gen'), score('agenda', 'gen'), score('general', 'gnrl'), score('general', 'x')]).toEqual([100, 80, 70, 60, 30, 0]);
    expect(labels(ranked(items, 'gen'))).toEqual([['Places', ['general', 'design']]]);
  });
  it('finds people one hasn’t written to, apart, and direct messages by login', () => {
    expect(labels(ranked(items, 'gi'))).toEqual([['People', ['Gina']]]);
    expect(labels(ranked(items, 'bruno'))[0]).toEqual(['Places', ['Bruno Berg']]);
  });
  it('keeps to rooms after "#"', () => {
    expect(labels(ranked(items, '#'))).toEqual([['Rooms', ['design', 'general']]]);
    expect(ranked(items, '#bruno')).toEqual([]);
  });
  it('shows the places open lately first, then each kind', () => {
    expect(labels(ranked(items, '', ['room 3', 'room gone']))).toEqual([['Recent', ['Bruno Berg']], ['Pages', ['Notifications', 'Settings', 'Threads']], ['Rooms', ['design', 'general']]]);
  });
  it('puts a place open lately above another as good', () => {
    const two = catalogue({ rows: [{ id: 'a', kind: 'room', name: 'sales-a', members: [] }, { id: 'b', kind: 'room', name: 'sales-b', members: [] }] });
    expect(ranked(two, 'sales', ['room b'])[0].items[0].label).toBe('sales-b');
  });
  it('remembers fifteen places, newest first, across visits', async () => {
    const values = {};
    const storage = { get: async (k) => values[k], set: async (k, v) => { values[k] = v; } };
    const first = recents(storage, 'U');
    for (let i = 0; i < 20; i += 1) first.add(`room ${i}`);
    first.add('room 3');
    await first.ready; await new Promise((r) => setTimeout(r, 0));
    const next = recents(storage, 'U');
    await next.ready;
    expect(next.all()).toHaveLength(MOST_RECENT);
    expect(next.all().slice(0, 2)).toEqual(['room 3', 'room 19']);
  });
});

describe('next unread', () => {
  const o = (id, room, level, when, more = {}) => ({ id, unread: true, attentionLevel: level, createdAt: when, room: { id: room }, eventId: `E${id}`, ...more });
  const rows = [{ id: 'A', unread: false }, { id: 'B', unread: true }, { id: 'C', unread: true }];
  it('takes what asks for attention first, in the menu’s order, newest of it', () => {
    const list = [o('1', 'A', Level.AMBIENT, '5'), o('2', 'C', Level.IMPORTANT, '2'), o('3', 'B', Level.IMPORTANT, '3'), o('4', 'B', Level.IMPORTANT, '4')];
    expect(nextUnread(list, rows)).toEqual({ path: 'r/B/m/E4', eventId: 'E4', ids: ['4', '3'] });
    expect(nextUnread([list[0]], rows).path).toBe('r/A/m/E1');
  });
  it('then a room with only an unread mark, not the open one', () => {
    expect(nextUnread([{ ...o('1', 'A', Level.IMPORTANT, '1'), unread: false }], rows, { current: 'B' })).toEqual({ path: 'r/C', eventId: null, ids: [] });
    expect(nextUnread([], [rows[0]])).toBeNull();
  });
});
