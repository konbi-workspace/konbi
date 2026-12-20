import { describe, expect, it, vi } from 'vitest';
import { beforeWindow, clockLabel, dayLabel, latestMessageId, mentions, rows, systemText } from '../src/lib/timeline.js';
import { ATTEMPTS, createOutbox, pendingEvents } from '../src/lib/outbox.js';
import { SEND_EVERY_MS, SHOWN_MS, createTyping, throttled, typingText } from '../src/lib/typing.js';
import { createDrafts } from '../src/lib/drafts.js';
import * as view from '../src/lib/view.js';

// Local times, so that days don't depend on where the tests run.
const at = (day, time) => new Date(`2026-03-${day}T${time}:00`).toISOString();
const post = (id, who, when, more = {}) => ({ id, actorId: who, createdAt: when, event: { kind: 'messagePosted', roomId: 'R', body: id, attachments: [], reactions: [], replyCount: 0, threadParticipants: [], ...more } });
const sys = (id, kind, who, when) => ({ id, actorId: who, createdAt: when, event: { kind, roomId: 'R' } });
const shape = (list) => list.map((r) => (r.type === 'message' ? `${r.key}${r.grouped ? '+' : ''}` : r.type));

describe('the timeline’s rows', () => {
  it('starts each day with a rule and groups one person’s messages for five minutes', () => {
    const list = rows([post('a', 'U1', at('01', '10:00')), post('b', 'U1', at('01', '10:04')), post('c', 'U1', at('01', '10:10')), post('d', 'U2', at('01', '10:11')), post('e', 'U2', at('02', '10:12'))], { viewerId: 'U9' });
    expect(shape(list)).toEqual(['day', 'a', 'b+', 'c', 'd', 'day', 'e']);
  });
  it('puts the New rule before the first later message of someone else, once', () => {
    const events = [post('a', 'U2', at('01', '09:00')), post('mine', 'U1', at('01', '10:00')), post('b', 'U2', at('01', '10:01')), post('c', 'U2', at('01', '10:02'))];
    expect(shape(rows(events, { viewerId: 'U1', newAfter: at('01', '09:30') }))).toEqual(['day', 'a', 'mine', 'new', 'b', 'c+']);
    expect(shape(rows(events, { viewerId: 'U1' }))).not.toContain('new');
  });
  it('keeps thread replies out of the room unless sent there too, and shows them in their thread', () => {
    const events = [post('root', 'U1', at('01', '10:00')), post('reply', 'U2', at('01', '10:01'), { threadRootEventId: 'root' }), post('echo', 'U2', at('01', '10:02'), { threadRootEventId: 'root', echoOfEventId: 'reply' })];
    expect(shape(rows(events))).toEqual(['day', 'root', 'echo']);
    expect(shape(rows(events, { thread: true }))).toEqual(['day', 'root', 'reply', 'echo']);
  });
  it('shows who came and went unless the room hides it, and skips what it doesn’t know', () => {
    const events = [sys('j', 'userJoinedRoom', 'U2', at('01', '10:00')), sys('x', 'somethingNew', 'U2', at('01', '10:00')), post('a', 'U2', at('01', '10:01'))];
    expect(shape(rows(events))).toEqual(['day', 'system', 'a']);
    expect(shape(rows(events, { membership: false }))).toEqual(['day', 'a']);
    expect(systemText('userJoinedRoom', 'Bob')).toBe('Bob joined');
  });
  it('marks messages naming the viewer, and never groups a deleted one or a reply', () => {
    const list = rows([post('a', 'U2', at('01', '10:00'), { body: 'hello' }), post('b', 'U2', at('01', '10:01'), { body: 'hi @alice' }), post('c', 'U2', at('01', '10:02'), { body: null, deletedAt: at('01', '10:03') }),
      post('d', 'U2', at('01', '10:02')), post('e', 'U2', at('01', '10:03'), { inReplyTo: 'a' })], { viewerId: 'U1', login: 'alice' });
    expect(list.slice(1).map((r) => [r.key, r.grouped, r.mention, r.deleted])).toEqual([['a', false, false, false], ['b', false, true, false], ['c', false, false, true], ['d', false, false, false], ['e', false, false, false]]);
  });
  it('knows a mention from an address or code', () => {
    for (const body of ['@alice', 'hi @Alice!', '(@all)', 'ping @here.', 'a\n@alice, look']) expect(mentions(body, 'alice'), body).toBe(true);
    for (const body of ['bob@alice.test', '@alicia', '`@alice`', '```\n@all\n```', '@alice.martin', '', null]) expect(mentions(body, 'alice'), String(body)).toBe(false);
  });
  it('knows when the first new message may be older than what is loaded', () => {
    const events = [post('a', 'U2', at('01', '10:00'))];
    expect([beforeWindow(at('01', '09:00'), events), beforeWindow(at('01', '11:00'), events), beforeWindow(null, events), beforeWindow(at('01', '09:00'), [])]).toEqual([true, false, false, false]);
  });
  it('writes a short time for the narrow column', () => {
    const date = new Date('2026-03-02T14:05:00');
    expect([clockLabel(date, 'en-US'), clockLabel(date, 'de-DE')]).toEqual(['02:05', '14:05']);
  });
  it('names today and yesterday, and finds the newest message', () => {
    const now = new Date('2026-03-02T08:00:00');
    expect([dayLabel(new Date('2026-03-02T00:10:00'), now), dayLabel(new Date('2026-03-01T23:50:00'), now)]).toEqual(['Today', 'Yesterday']);
    expect(dayLabel(new Date('2025-12-31T12:00:00'), now, 'en-GB')).toContain('2025');
    expect(latestMessageId([post('a', 'U1', at('01', '10:00')), sys('j', 'userJoinedRoom', 'U2', at('01', '10:01'))])).toBe('a');
  });
});

describe('messages on their way', () => {
  const failure = (code) => Object.assign(new Error('no'), { code });
  const make = (send) => { const sent = []; const box = createOutbox({ prepare: () => ({ send }), onSent: (item, result) => sent.push(result), wait: async () => {} }); return { box, sent }; };

  it('shows a message at once and takes it away when the server has it', async () => {
    const { box, sent } = make(async () => 'ok');
    const done = box.send({ roomId: 'R', body: 'hi' });
    expect(pendingEvents(box.all(), { roomId: 'R', viewerId: 'U1' }).map((e) => [e.event.body, e.pending.state])).toEqual([['hi', 'sending']]);
    expect(pendingEvents(box.all(), { roomId: 'R', threadRootEventId: 'root', viewerId: 'U1' })).toEqual([]);
    await done;
    expect([box.all(), sent]).toEqual([[], ['ok']]);
  });
  it('sends again with the same operation while it makes sense', async () => {
    const send = vi.fn().mockRejectedValueOnce(failure(10)).mockRejectedValueOnce(failure(14)).mockResolvedValue('ok');
    const { box, sent } = make(send);
    await box.send({ roomId: 'R', body: 'hi' });
    expect([send.mock.calls.length, sent]).toEqual([3, ['ok']]);
  });
  it('says why it failed, retries on demand and can be discarded', async () => {
    const send = vi.fn().mockRejectedValue(failure(14));
    const { box } = make(send);
    await box.send({ roomId: 'R', body: 'hi' });
    expect([send.mock.calls.length, box.all()[0].state, box.all()[0].error]).toEqual([ATTEMPTS, 'failed', 'Not sent.']);
    send.mockRejectedValue(failure(7));
    await box.retry(box.all()[0].key);
    expect([send.mock.calls.length, box.all()[0].error]).toEqual([ATTEMPTS + 1, 'You can’t write here.']);
    box.discard(box.all()[0].key);
    expect(box.all()).toEqual([]);
  });
  it('sends a conversation’s messages one after the other, in the order written', async () => {
    const waiting = [];
    const order = [];
    const box = createOutbox({ prepare: ({ body }) => ({ send: () => new Promise((resolve, reject) => { order.push(body); waiting.push({ resolve, reject }); }) }), wait: async () => {} });
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const done = ['one', 'two', 'three'].map((body) => box.send({ roomId: 'R', body }));
    box.send({ roomId: 'S', body: 'elsewhere' });
    expect(order).toEqual(['one', 'elsewhere']);
    waiting[0].reject(failure(7));                        // a refused one doesn't hold the next
    await settle();
    expect(order).toEqual(['one', 'elsewhere', 'two']);
    waiting[2].resolve('ok');
    await settle();
    expect(order.at(-1)).toBe('three');
    waiting[3].resolve('ok');
    await Promise.all(done);
  });
  it('lets what is written after an upload go ahead of it', () => {
    const order = [];
    const box = createOutbox({ prepare: ({ body }) => ({ send: () => { order.push(body); return new Promise(() => {}); } }) });
    box.send({ roomId: 'R', body: 'upload', files: [{ file: { name: 'a', size: 1 } }] });
    box.send({ roomId: 'R', body: 'text' });
    expect(order).toEqual(['upload', 'text']);
  });
  it('does not offer a retry once the retry window ended', async () => {
    const { box } = make(async () => { throw Object.assign(new Error('late'), { name: 'MessageSendExpiredError' }); });
    await box.send({ roomId: 'R', body: 'hi' });
    expect(box.all()[0].final).toBe(true);
  });
});

describe('typing', () => {
  const event = (kind, who, thread) => ({ actorId: who, event: { case: kind, value: { roomId: 'R', threadRootEventId: thread } } });
  it('shows others for a few seconds, per conversation, until they post', () => {
    let time = 0;
    const typing = createTyping({ viewerId: () => 'me', now: () => time });
    typing.take(event('userTyping', 'me'));
    typing.take(event('userTyping', 'bob'));
    typing.take(event('userTyping', 'eve', 'root'));
    expect([typing.list('R'), typing.list('R', 'root'), typing.list('S')]).toEqual([['bob'], ['eve'], []]);
    expect(typing.take(event('messagePosted', 'bob'))).toBe(true);
    expect(typing.list('R')).toEqual([]);
    time = SHOWN_MS + 1;
    expect(typing.list('R', 'root')).toEqual([]);
  });
  it('words it, and sends at most every two seconds', () => {
    expect([typingText([]), typingText(['Bob']), typingText(['Bob', 'Eve']), typingText(['a', 'b', 'c'])]).toEqual(['', 'Bob is typing…', 'Bob and Eve are typing…', 'Several people are typing…']);
    let time = 0;
    const send = vi.fn();
    const press = throttled(send, () => time);
    press(); press(); time = SEND_EVERY_MS; press(); press.reset(); press();
    expect(send).toHaveBeenCalledTimes(3);
  });
});

describe('drafts', () => {
  const storage = () => { const kept = new Map(); return { kept, get: async (k) => kept.get(k) ?? null, set: async (k, v) => { kept.set(k, v); }, remove: async (k) => { kept.delete(k); } }; };
  it('keeps what wasn’t sent, per person and conversation, and forgets what was', async () => {
    vi.useFakeTimers();
    const store = storage();
    const drafts = createDrafts(store, 'U1');
    drafts.set('R', 'half');
    expect(drafts.peek('R')).toBe('half');
    await vi.advanceTimersByTimeAsync(600);
    expect(await createDrafts(store, 'U1').load('R')).toBe('half');
    expect(await createDrafts(store, 'U2').load('R')).toBe('');
    drafts.set('R', '');
    await vi.advanceTimersByTimeAsync(0);
    expect(store.kept.size).toBe(0);
    vi.useRealTimers();
  });
  it('works without storage', async () => {
    const drafts = createDrafts(undefined, 'U1');
    expect(await drafts.load('R')).toBe('');
    drafts.set('R', '');
  });
});

describe('what a message shows', () => {
  const who = (id) => view.person(id, { login: 'bob', displayName: 'Bob Test' }, { addresses: { bob: 'bob@konbi.test' } });
  it('draws a person with the address Mail knows them by', () => {
    expect(who('U2')).toMatchObject({ name: 'Bob Test', email: 'bob@konbi.test' });
    expect(view.person('U3', { login: 'eve', displayName: '' })).toMatchObject({ name: 'eve', email: 'eve' });
    expect(view.person('U4', { deleted: true, displayName: 'Old' }).name).toBe('Deleted user');
  });
  it('shows reactions as emoji, files, the answered message and the thread', () => {
    const events = [post('a', 'U2', at('01', '10:00'), { body: 'question\nwith lines' }),
      post('b', 'U2', at('01', '10:01'), { inReplyTo: 'a', updatedAt: at('01', '10:02'), attachments: [{ id: 'f', filename: 'plan.pdf' }], replyCount: 2, threadParticipants: [{ id: 'U2' }],
        reactions: [{ emoji: 'tada', count: 3, hasReacted: true, users: [{ displayName: 'Bob' }] }, { emoji: 'nope_unknown', count: 0 }] })];
    const row = rows(events).at(-1);
    const shown = view.message(row, { who, find: (id) => events.find((e) => e.id === id) });
    expect(shown.reply).toEqual({ name: 'Bob Test', text: 'question with lines' });
    expect(shown.reactions).toEqual([{ name: 'tada', emoji: '🎉', count: 3, mine: true, title: 'Bob and 2 more' }]);
    expect([shown.files, shown.thread.count, shown.edited]).toEqual([[{ id: 'f', filename: 'plan.pdf' }], 2, true]);
  });
});
