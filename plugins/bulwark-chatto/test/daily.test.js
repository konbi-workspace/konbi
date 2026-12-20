import { describe, expect, it } from 'vitest';
import { NotificationAttentionLevel as Level, NotificationSignalKind as Kind } from '@chatto/client/api/notifications';
import { ThreadOrder, ThreadRootAuthorFilter } from '@chatto/client/api/threads';
import { byDay, notificationRows, readIds, summary, targetPath, whenLabel } from '../src/lib/notify.js';
import { notificationsPath, parsePath, threadsPath } from '../src/lib/route.js';
import { createSeen } from '../src/lib/seen.js';
import { causes, choice, places, saved } from '../src/lib/rules.js';
import { changesThreads, oneLine, threadQuery, threadRow } from '../src/lib/threads.js';
import { customStatus, expiryFor } from '../src/lib/status.js';

const alice = { id: 'U1', displayName: 'Alice', login: 'alice' };
const bruno = { id: 'U2', displayName: 'Bruno', login: 'bruno' };
let n = 0;
const note = (signalKind, more = {}) => ({ id: `N${(n += 1)}`, createdAt: `2026-11-28T10:00:${String(n).padStart(2, '0')}.000Z`, actor: alice, signalKind, targetSupported: true,
  room: { id: 'R1', name: 'general' }, eventId: 'E1', threadRootId: null, attentionLevel: Level.IMPORTANT, unread: true, reactionEmoji: null, ...more });

describe('notifications', () => {
  it('say who did what, without the message', () => {
    expect(summary([note(Kind.DIRECT_MENTION)])).toBe('Alice mentioned you');
    expect(summary([note(Kind.DIRECT_MESSAGE), note(Kind.DIRECT_MESSAGE)])).toBe('Alice sent you 2 messages');
    expect(summary([note(Kind.REACTION, { reactionEmoji: '👍' }), note(Kind.REACTION, { actor: bruno, reactionEmoji: 'tada' })])).toBe('Alice and Bruno reacted 👍 🎉');
    expect(summary([note(Kind.FOLLOWED_THREAD), note(Kind.FOLLOWED_THREAD, { actor: bruno }), note(Kind.FOLLOWED_THREAD, { actor: { id: 'U3', login: 'chloe' } })])).toBe('Alice and 2 others replied in a thread you follow');
    expect(summary([note(Kind.ROOM_INVITATION, { actor: null })])).toBe('Someone invited you to a room');
    expect(summary([note('something-new')])).toBe('Something new for you');
  });
  it('lead to the exact message, in its thread', () => {
    expect(targetPath(note(Kind.REPLY))).toBe('r/R1/m/E1');
    expect(targetPath(note(Kind.REPLY, { threadRootId: 'T1' }))).toBe('r/R1/t/T1/m/E1');
    expect(targetPath(note(Kind.ROOM_INVITATION, { eventId: '' }))).toBe('r/R1');
    expect(targetPath(note(Kind.REPLY, { room: null }))).toBeNull();
    expect(parsePath(targetPath(note(Kind.REPLY, { threadRootId: 'T1' })))).toEqual({ page: 'chat', kind: 'r', id: 'R1', thread: 'T1', message: 'E1' });
  });
  it('are filtered by kind and by unread, newest first', () => {
    const list = [note(Kind.REACTION, { reactionEmoji: '👍', unread: false }), note(Kind.DIRECT_MENTION, { eventId: 'E2' }), note(Kind.FOLLOWED_THREAD, { threadRootId: 'T', unread: false }), note(Kind.DIRECT_MESSAGE, { room: { id: 'D1', name: '' } })];
    const texts = (filter) => notificationRows(list, filter).map((r) => r.text);
    expect(texts()).toEqual(['Alice sent you a message', 'Alice replied in a thread you follow', 'Alice mentioned you', 'Alice reacted 👍']);
    expect(texts({ status: 'unread' })).toEqual(['Alice sent you a message', 'Alice mentioned you']);
    expect(texts({ type: 'replies' })).toEqual(['Alice replied in a thread you follow']);
    expect(texts({ type: 'mentions', status: 'unread' })).toEqual(['Alice mentioned you']);
    expect(readIds(list)).toEqual([list[0].id, list[2].id]);
  });
  it('count only the unread ones in a row that stands for several', () => {
    const [row] = notificationRows([note(Kind.DIRECT_MESSAGE, { unread: false }), note(Kind.DIRECT_MESSAGE), note(Kind.DIRECT_MESSAGE)]);
    expect([row.text, row.unread, row.ids.length, row.unreadIds.length, row.direct]).toEqual(['Alice sent you 2 messages', true, 3, 2, true]);
  });
  it('go under their day, with how long ago for today', () => {
    const now = new Date(2026, 10, 28, 12, 0);
    const at = (day, hour, minute = 0) => new Date(2026, 10, day, hour, minute);
    expect(byDay([at(28, 11), at(28, 9), at(27, 9)], (d) => d, now, 'en-GB').map((d) => [d.label, d.items.length])).toEqual([['Today', 2], ['Yesterday', 1]]);
    expect([whenLabel(at(28, 12), now), whenLabel(at(28, 11, 55), now), whenLabel(at(28, 9), now), whenLabel(at(27, 9, 5), now, 'en-GB')]).toEqual(['now', '5 min ago', '3 h ago', '09:05']);
  });
  it('keep their filters in the address', () => {
    expect(notificationsPath()).toBe('notifications');
    expect(notificationsPath({ status: 'unread', type: 'mentions' })).toBe('notifications/unread/mentions');
    expect(parsePath('notifications/unread/mentions')).toEqual({ page: 'chat', view: 'notifications', status: 'unread', type: 'mentions' });
    expect(parsePath('notifications/nonsense')).toEqual({ page: 'chat', view: 'notifications', status: 'all', type: 'all' });
  });
  it('are read once their message is shown, an invitation at once', () => {
    const read = [];
    const seen = createSeen((id) => read.push(id));
    seen.expect('E1', ['N1', 'N2']);
    seen.shown('E9');
    expect(read).toEqual([]);
    seen.shown('E1');
    seen.shown('E1');
    seen.expect(null, ['N3']);
    expect(read).toEqual(['N1', 'N2', 'N3']);
  });
});

describe('notification rules', () => {
  const policy = { overrides: { replies: 1, reactions: null }, effective: { replies: 1, reactions: 2 } };
  it('offer only what can happen at a place', () => {
    const fields = (place) => causes(place).map((c) => c.field);
    expect(fields({ kind: 'server' })).toHaveLength(10);
    expect(fields({ kind: 'room' })).not.toContain('directMessages');
    expect(fields({ kind: 'room', direct: true })).toContain('directMessages');
    expect(fields({ kind: 'room', direct: true })).not.toContain('roomMessages');
    expect(fields({ kind: 'roomGroup' })).toContain('roomInvitations');
  });
  it('take the wider place’s choice unless one is set', () => {
    expect(choice(policy, 'reactions', 'server').value).toBe('2');
    expect(choice(policy, 'reactions', 'room')).toMatchObject({ value: 'inherit' });
    expect(choice(policy, 'reactions', 'room').options[0].label).toBe('Same as above: Notification');
    expect(choice(policy, 'replies', 'room')).toMatchObject({ value: '1' });
    expect(choice(policy, 'replies', 'room').options[0].label).toBe('Same as above');
    expect([saved('inherit'), saved('4')]).toEqual([null, 4]);
  });
  it('are set everywhere, for a group, a room or a direct message, each with its address', () => {
    const list = places([{ id: 'G1', name: 'Lobby', rows: [{ id: 'R1', name: 'general' }] }, { id: 'other', name: 'Rooms', rows: [{ id: 'R2', name: 'zeta' }] }], [{ id: 'D1', name: 'Bruno' }]);
    expect(list.map((p) => p.label)).toEqual(['Everywhere', 'Group: Lobby', '#general', '#zeta', 'Direct message: Bruno']);
    for (const place of list) expect(parsePath(place.path).scope).toEqual(place.scope);
    expect(list.at(-1).direct).toBe(true);
  });
});

describe('my threads', () => {
  it('ask for what the tabs and switches say', () => {
    expect(threadQuery({ tab: 'mine', status: 'unread', order: 'age', query: ' x ' }, { offset: 30 }))
      .toEqual({ query: 'x', unreadOnly: true, rootAuthorFilter: ThreadRootAuthorFilter.VIEWER, order: ThreadOrder.CREATED, limit: 30, offset: 30 });
    expect(threadQuery()).toMatchObject({ unreadOnly: false, rootAuthorFilter: ThreadRootAuthorFilter.UNSPECIFIED, order: ThreadOrder.ACTIVITY });
    expect([threadsPath({ tab: 'mine', status: 'unread' }), parsePath('threads/mine/unread')]).toEqual(['threads/mine/unread', { page: 'chat', view: 'threads', tab: 'mine', status: 'unread' }]);
  });
  it('show the first message on one line', () => {
    expect(oneLine('## Plan\n\n- **bold** [link](http://x) `code`\n```js\na()\n```')).toBe('Plan bold link code a()');
    const thread = { roomId: 'R1', roomName: 'general', threadRootEventId: 'T1', isDirectMessage: false, hasUnreadReplies: true, lastReplyAt: '2026-11-28T10:00:00Z',
      rootMessage: { id: 'T1', actorId: 'U1', actor: alice, createdAt: '2026-11-27T10:00:00Z', event: { body: 'Hello\nthere' } }, latestReply: { id: 'E5' }, participants: [alice, bruno] };
    expect(threadRow(thread)).toMatchObject({ text: 'Hello there', room: '#general', unread: true, latestId: 'E5', second: bruno, at: new Date('2026-11-28T10:00:00Z') });
    expect(threadRow(thread, { order: 'age' }).at).toEqual(new Date('2026-11-27T10:00:00Z'));
  });
  it('name a direct message after the others, and say when the first message is gone', () => {
    const row = threadRow({ roomId: 'D', threadRootEventId: 'T', isDirectMessage: true, directMessageParticipants: [alice, bruno], rootMessage: null, latestReply: null, participants: [] }, { viewerId: 'U1' });
    expect([row.room, row.text, row.at]).toEqual(['Bruno', 'Deleted message', null]);
  });
  it('are read again after a reply or a change', () => {
    const event = (kind, value = {}) => ({ event: { case: kind, value } });
    expect(changesThreads(event('messagePosted', { threadRootEventId: 'T' }), [])).toBe(true);
    expect(changesThreads(event('messagePosted', { roomId: 'R1' }), [])).toBe(false);
    expect(changesThreads(event('messageEdited', { roomId: 'R1' }), [{ roomId: 'R1' }])).toBe(true);
    expect(changesThreads(event('messageEdited', { roomId: 'R2' }), [{ roomId: 'R1' }])).toBe(false);
    expect(changesThreads(event('userTyping', { threadRootEventId: 'T' }), [])).toBe(false);
  });
});

describe('a custom status', () => {
  const now = new Date(2026, 10, 25, 15, 30).getTime();            // a Wednesday
  it('shows a ready-made one in words, and none once its time has passed', () => {
    const status = { emoji: '🌴', text: 'chatto:status:vacation' };
    expect(customStatus({ customStatus: status }, now)).toEqual({ emoji: '🌴', text: 'On vacation', expiresAt: null });
    expect(customStatus({ customStatus: { emoji: '🚲', text: 'Cycling', expiresAt: new Date(now - 1).toISOString() } }, now)).toBeNull();
    expect(customStatus({ customStatus: { emoji: '🚲', text: 'Cycling', expiresAt: { toDate: () => new Date(now + 1000) } } }, now)?.text).toBe('Cycling');
    expect(customStatus({}, now)).toBeNull();
  });
  it('is cleared after a while, tonight, or on Sunday', () => {
    const at = new Date(now);
    expect(expiryFor('never', '', at)).toBeNull();
    expect(expiryFor('1h', '', at)).toEqual(new Date(2026, 10, 25, 16, 30));
    expect(expiryFor('today', '', at)).toEqual(new Date(2026, 10, 25, 23, 59, 59));
    expect(expiryFor('week', '', at)).toEqual(new Date(2026, 10, 29, 23, 59, 59));
    expect(expiryFor('week', '', new Date(2026, 10, 29, 9))).toEqual(new Date(2026, 10, 29, 23, 59, 59));
    expect(expiryFor('custom', '2026-11-26T08:00', at)).toEqual(new Date(2026, 10, 26, 8));
    expect(expiryFor('custom', 'x', at)).toBeNull();
  });
});
