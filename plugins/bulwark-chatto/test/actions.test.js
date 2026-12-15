import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Threading, actionsFor, permissions, references, roomRules, slowWait } from '../src/lib/actions.js';
import { queryAt, insertAt, mentionChoices } from '../src/lib/suggest.js';
import { quick, searchEmoji } from '../src/lib/emoji.js';
import { parsePath, pathFor } from '../src/lib/route.js';
import { renderMessage } from '../src/lib/markdown.js';
import { rows } from '../src/lib/timeline.js';
import { placeBeside } from '../src/lib/place.js';

const granted = (...names) => permissions({ permissions: names.map((permission) => ({ permission, granted: true })) });
const NOW = Date.parse('2026-03-01T12:00:00Z');
const post = (more = {}, who = 'U1', at = '2026-03-01T11:59:00Z') => ({ id: 'm', actorId: who, createdAt: at, event: { kind: 'messagePosted', roomId: 'R', body: 'hi', attachments: [], replyCount: 0, ...more } });
const may = (event, context = {}) => actionsFor(event, { viewerId: 'U1', may: granted('message.post', 'message.react', 'message.post-in-thread'), editWindowSeconds: 3600, now: NOW, ...context });

describe('what may be done with a message', () => {
  it('offers its writer everything, others no change', () => {
    expect(may(post())).toEqual({ react: true, reply: true, thread: true, edit: true, delete: true });
    expect(may(post({}, 'U2'))).toEqual({ react: true, reply: true, thread: true, edit: false, delete: false });
  });
  it('ends editing after the window, except for who manages messages', () => {
    const old = post({}, 'U1', '2026-03-01T09:00:00Z');
    expect([may(old).edit, may(old).delete]).toEqual([false, true]);
    const other = may(post({}, 'U2', '2026-01-01T00:00:00Z'), { may: granted('message.manage') });
    expect([other.edit, other.delete, other.react, other.reply]).toEqual([true, true, false, false]);
  });
  it('follows the room’s way with threads', () => {
    expect(may(post(), { threading: Threading.REQUIRED })).toMatchObject({ reply: false, thread: true });
    expect(may(post(), { threading: Threading.DISABLED })).toMatchObject({ reply: true, thread: false });
    expect(may(post({ replyCount: 2 }), { threading: Threading.DISABLED }).thread).toBe(true);
    expect(may(post({ canReplyInThread: false })).thread).toBe(false);
    expect(may(post({ threadRootEventId: 'root' }), { inThread: true })).toMatchObject({ reply: true, thread: false });
  });
  it('offers nothing on a deleted message but its thread, and nothing on one still on its way', () => {
    expect(may(post({ body: null, deletedAt: 'x', replyCount: 1 }))).toEqual({ react: false, reply: false, thread: true, edit: false, delete: false });
    expect(Object.values(may({ ...post(), pending: {} })).some(Boolean)).toBe(false);
  });
  it('sends an echo’s actions to the reply it repeats', () => {
    const echo = post({ echoOfEventId: 'reply', echoFromThreadRootEventId: 'root', threadRootEventId: 'root' });
    expect(references(echo)).toEqual({ echo: true, editId: 'reply', threadId: 'root' });
    expect(may(echo)).toMatchObject({ reply: false, thread: true });
    expect(references(post())).toEqual({ echo: false, editId: 'm', threadId: 'm' });
  });
  it('holds nothing back before the permissions are known, and counts slow mode', () => {
    expect(permissions(undefined).post).toBe(true);
    expect(permissions({ permissions: [{ permission: 'message.post', granted: false }] }).post).toBe(false);
    expect(slowWait('2026-03-01T12:00:09.5Z', granted(), NOW)).toBe(10);
    expect([slowWait('2026-03-01T11:00:00Z', granted(), NOW), slowWait(null, granted(), NOW), slowWait('2026-03-01T13:00:00Z', granted('room.manage'), NOW)]).toEqual([0, 0, 0]);
  });
  it('reads a room’s rules where the library keeps them', () => {
    const entry = { room: { id: 'R', name: 'r', kind: 1, universal: false, threadingMode: Threading.REQUIRED, showMembershipEvents: false, slowModeSeconds: 10 },
      viewerState: { isMember: true, permissions: [{ permission: 'message.post', granted: true }], slowModeNextPostAt: { toDate: () => new Date(NOW + 5000) } }, memberUserIds: [] };
    expect(roomRules(entry)).toMatchObject({ threading: Threading.REQUIRED, membership: false, slowUntil: '2026-03-01T12:00:05.000Z', may: { post: true, react: false } });
    expect(roomRules(undefined)).toMatchObject({ threading: Threading.ENABLED, membership: true, slowUntil: null });
  });
  it('counts the replies under a thread’s first message', () => {
    const list = rows([{ ...post({ replyCount: 1 }), id: 'root' }, { ...post({ threadRootEventId: 'root' }), id: 'r1' }], { thread: 'root' });
    expect(list.map((r) => [r.type, r.key, r.grouped ?? r.count])).toEqual([['day', expect.any(String), undefined], ['message', 'root', false], ['replies', 'replies', 1], ['message', 'r1', false]]);
  });
});

describe('suggestions', () => {
  const at = (text) => queryAt(text, text.length);
  it('looks for people after @ and emoji after :', () => {
    expect(at('hi @bo')).toEqual({ kind: 'mention', name: 'bo', start: 3, end: 6 });
    expect(at('@')).toMatchObject({ kind: 'mention', name: '' });
    expect(at('well :ta')).toEqual({ kind: 'emoji', name: 'ta', start: 5, end: 8 });
  });
  it('leaves addresses, code, times and faces alone', () => {
    for (const text of ['me@exa', '`@bo', '```\n@bo', 'at 10:30', ':)', ':t', 'plain']) expect(at(text), text).toBeNull();
    expect(at('```x``` @bo')).toMatchObject({ kind: 'mention' });
  });
  it('puts the chosen one in place', () => {
    expect(insertAt('hi @bo there', '@bob ', 3, 6)).toEqual({ text: 'hi @bob  there', cursor: 8 });
  });
  it('offers the room’s people, then everyone', () => {
    const members = [{ id: 'U1', login: 'me' }, { id: 'U2', login: 'bob', displayName: 'Bob' }, { id: 'U3', login: 'x', deleted: true }, { id: 'U4', login: 'konbi-service' }];
    expect(mentionChoices(members, '', 'U1').map((c) => c.login)).toEqual(['bob', 'all', 'here']);
    expect(mentionChoices([], 'he', 'U1').map((c) => c.login)).toEqual(['here']);
  });
  it('finds emoji by name', () => {
    expect(quick()).toHaveLength(8);
    expect(searchEmoji('tada')[0]).toEqual({ name: 'tada', emoji: '🎉' });
    expect(searchEmoji(':joy:')[0].name).toBe('joy');
    expect(searchEmoji('', 5)).toHaveLength(5);
    expect(searchEmoji('zzzzzz')).toEqual([]);
  });
});

describe('addresses of threads', () => {
  const row = { id: 'R1', kind: 'room', members: [] };
  it('adds the thread to the conversation’s address and reads it back', () => {
    expect(pathFor(row, 'E9')).toBe('r/R1/t/E9');
    expect(parsePath('r/R1/t/E9')).toEqual({ page: 'chat', kind: 'r', id: 'R1', thread: 'E9' });
    expect(parsePath('r/R1/t')).toEqual({ page: 'chat', kind: 'r', id: 'R1' });
  });
});

describe('names and times in messages', () => {
  const html = (body) => renderToStaticMarkup(renderMessage(body, { isName: (n) => ['bob', 'all'].includes(n.toLowerCase()) }));
  it('marks the names of people, not other @words, addresses or code', () => {
    expect(html('hi @Bob, @all.')).toContain('<span class="chat-mention">@Bob</span>, <span class="chat-mention">@all</span>.');
    for (const body of ['@nobody', 'x@bob.test', '`@bob`']) expect(html(body), body).not.toContain('chat-mention');
  });
  it('shows a time token in the reader’s time, outside code', () => {
    expect(html('at <t:0:F> :tada:')).toMatch(/at <time class="chat-time" dateTime="1970-01-01T00:00:00.000Z">[^<]+<\/time> 🎉/);
    expect(html('`<t:0:F>`')).toContain('&lt;t:0:F&gt;');
    expect(html('<t:99999999999999:F>')).toContain('&lt;t:');
  });
});

describe('where a small box opens', () => {
  const view = { width: 800, height: 600 };
  const anchor = (top, right) => ({ top, bottom: top + 30, right });
  it('opens below the button, above when there’s no room, and stays in the window', () => {
    expect(placeBeside(anchor(100, 500), { width: 200, height: 100 }, view)).toEqual({ top: 134, left: 300 });
    expect(placeBeside(anchor(560, 500), { width: 200, height: 100 }, view).top).toBe(456);
    expect(placeBeside(anchor(10, 50), { width: 200, height: 100 }, view).left).toBe(8);
    expect(placeBeside(anchor(10, 900), { width: 200, height: 100 }, view).left).toBe(592);
  });
});
