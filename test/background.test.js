// What runs while the webmail is open: the app bar count and the pop-ups.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationAttentionLevel as Level, NotificationSignalKind as Kind } from '@chatto/client/api/notifications';
import { createWatcher, MAX_BODY, repeat, setBadge, startBackground } from '../src/lib/background.js';

const at = (s) => `2026-11-28T10:00:${String(s).padStart(2, '0')}.000Z`;
const note = (s, more = {}) => ({ id: `N${s}`, createdAt: at(s), actor: { id: 'U1', displayName: 'Alice' }, signalKind: Kind.DIRECT_MENTION, targetSupported: true,
  room: { id: 'R1', name: 'general' }, eventId: `E${s}`, threadRootId: null, attentionLevel: Level.IMPORTANT, unread: true, ...more });

function watch({ quiet = () => false } = {}) {
  const state = { occurrences: [], count: 0, shown: [], badges: [], pause: async () => {} };
  const poll = createWatcher({
    list: async () => ({ occurrences: state.occurrences, importantUnreadCount: state.count }),
    badge: (n) => { state.badges.push(n); }, show: (p) => { state.shown.push(p); }, quiet, pause: () => state.pause(),
  });
  return { state, poll };
}

describe('the watcher', () => {
  it('counts, and keeps quiet about what was already there', async () => {
    const { state, poll } = watch();
    state.occurrences = [note(1)]; state.count = 1;
    await poll(); await poll();
    // Each reading says the count: the page may have set another in between.
    expect([state.badges, state.shown]).toEqual([[1, 1], []]);
  });
  it('shows what is new, once', async () => {
    const { state, poll } = watch();
    await poll();
    state.occurrences = [note(2)]; state.count = 1;
    await poll(); await poll();
    expect(state.shown).toEqual([{ title: 'Alice mentioned you', body: '#general', tag: 'chat-N2', path: 'r/R1/m/E2' }]);
    expect(state.badges).toEqual([0, 1, 1, 1]);
  });
  it('says what was written, cut to what a pop-up holds', async () => {
    const shown = [];
    let occurrences = [];
    const poll = createWatcher({
      list: async () => ({ occurrences, importantUnreadCount: 1 }), badge: () => {}, show: (p) => { shown.push(p); }, quiet: () => false, pause: async () => {},
      read: async (room, event) => (room === 'R1' && event === 'E2' ? `Bonjour\n${'x'.repeat(400)}` : ''),
    });
    await poll();
    occurrences = [note(2)];
    await poll();
    expect(shown[0].body.startsWith('#general · Bonjour x')).toBe(true);
    expect(shown[0].body).toHaveLength(MAX_BODY);
  });
  it('says nothing of what an open conversation read meanwhile', async () => {
    const { state, poll } = watch();
    await poll();
    state.occurrences = [note(2)]; state.count = 1;
    state.pause = async () => { state.occurrences = [note(2, { unread: false })]; state.count = 0; };
    await poll();
    expect([state.shown, state.badges]).toEqual([[], [0, 1, 0]]);
  });
  it('pops nothing up for the unimportant, or during “Do not disturb”, also afterwards', async () => {
    let dnd = true;
    const { state, poll } = watch({ quiet: () => dnd });
    await poll();
    state.occurrences = [note(2)]; await poll();
    dnd = false; await poll();
    state.occurrences = [note(3, { attentionLevel: Level.AMBIENT }), note(2)]; await poll();
    expect(state.shown).toEqual([]);
  });
  it('gathers many into three and a count', async () => {
    const { state, poll } = watch();
    await poll();
    state.occurrences = [1, 2, 3, 4, 5].map((s) => note(s));
    await poll();
    expect(state.shown.map((p) => p.title)).toEqual(['Alice mentioned you', 'Alice mentioned you', 'Alice mentioned you', '2 more in Chat']);
  });
});

describe('running', () => {
  afterEach(() => vi.useRealTimers());
  it('tries less often after failures, and as often as before after a success', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const stop = repeat(async () => { calls += 1; if (calls <= 2) throw new Error('down'); }, 1000);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2000);                       // one skipped, then the second try
    expect(calls).toBe(2);
    await vi.advanceTimersByTimeAsync(4000);                       // three skipped
    expect(calls).toBe(3);
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toBe(5);
    stop();
  });
  it('shows no count of zero', async () => {
    const pages = [];
    const api = { ui: { setPages: async (p) => pages.push(p[0].badge) } };
    await setBadge(api, 3); await setBadge(api, 0); await setBadge(api, 1_000_000);
    expect(pages).toEqual([3, undefined, 99999]);
  });
  it('does nothing for someone without Chat, and asks again later', async () => {
    vi.useFakeTimers();
    let asked = 0;
    const scope = { fetch: async () => { throw new Error('not to be called'); } };
    const stop = startBackground({ proxy: { accounts: async () => { asked += 1; return []; } } }, { scope, retryMs: 1000 });
    await vi.advanceTimersByTimeAsync(1500);
    expect(asked).toBe(2);
    stop();
  });
  it('reports nobody present whom Chat refuses', async () => {
    vi.useFakeTimers();
    const asked = [];
    const api = { proxy: {
      accounts: async () => [{ credentialId: 'api', connected: true, origin: 'http://chat.test' }, { credentialId: 'tickets', connected: true, origin: 'http://tickets.test' }],
      fetch: async (_, url) => { asked.push(new URL(url).pathname); return { status: 403, headers: { 'content-type': 'application/json' }, body: new TextEncoder().encode('{"code":"permission_denied"}').buffer }; },
    } };
    const scope = { fetch: globalThis.fetch };
    const original = globalThis.fetch;
    globalThis.fetch = (...args) => scope.fetch(...args);          // the library reads the frame's fetch
    const stop = startBackground(api, { scope, retryMs: 60_000 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((p) => p.startsWith('/api/connect/'))).toBe(true);
    expect(asked.some((p) => p.includes('Presence'))).toBe(false);
    stop();
    globalThis.fetch = original;
  });
});
