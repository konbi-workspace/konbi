// Administration (M5): the server's pages.
import { describe, expect, it } from 'vitest';
import { blockedList, configProblem, health, neighbourOrigin, pretty, size, words } from '../src/lib/admin-server.js';
import { pageStore } from '../src/lib/admin.js';
import { adminPath, parsePath } from '../src/lib/route.js';

describe('addresses', () => {
  it('name bots, codes, events and jobs', () => {
    expect(parsePath(adminPath('bot', 'B1'))).toMatchObject({ section: 'bots', edit: { what: 'bot', id: 'B1' } });
    expect(parsePath(adminPath('new-code'))).toMatchObject({ section: 'invites', edit: { what: 'new-code' } });
    expect(parsePath(adminPath('event', '42')).edit).toEqual({ what: 'event', id: '42' });
    expect(parsePath(adminPath('job', 'a/b')).edit).toEqual({ what: 'job', id: 'a/b' });
    expect([parsePath(adminPath('server')).section, parsePath('admin/server/job/1').edit]).toEqual(['server', undefined]);
  });
});

describe('settings', () => {
  const good = { name: '', description: '', motd: '', welcome: '' };
  it('hold Chatto’s lengths', () => {
    expect(configProblem(good)).toBeNull();
    expect(configProblem({ ...good, name: 'a'.repeat(81) })).toMatch(/name/);
    expect(configProblem({ ...good, motd: 'a'.repeat(1001) })).toMatch(/message of the day/);
  });
  it('read blocked names once each', () => {
    expect(blockedList(' root\nadmin, root ,\n\n')).toEqual(['root', 'admin']);
  });
  it('take a neighbour as a host or a web address', () => {
    expect([neighbourOrigin('chat.example.org'), neighbourOrigin(' https://a.example.org/x?y '), neighbourOrigin('http://b.example.org:8080')]).toEqual(['https://chat.example.org', 'https://a.example.org', 'http://b.example.org:8080']);
    for (const typed of ['', 'chat', 'javascript:alert(1)', 'ftp://a.example.org', 'a b.example.org']) expect(neighbourOrigin(typed)).toBeNull();
  });
});

describe('the dashboard', () => {
  const system = { connected: true, projections: [], workers: [{ key: 'mail', health: 'healthy' }], cleanup: { health: 'healthy', pending: 0 }, limits: [{ label: 'Storage', used: 1, most: -1 }], calls: null };
  it('says all is well, leaving out what isn’t reported', () => {
    expect(health(system).every((c) => c.ok)).toBe(true);
    expect(health({ ...system, projections: null, cleanup: null }).map((c) => c.id)).toEqual(['connection', 'workers', 'limits']);
  });
  it('puts trouble first, by name', () => {
    const checks = health({ ...system, workers: [{ key: 'mail', health: 'stalled' }], limits: [{ label: 'Storage', used: 95, most: 100 }], calls: { state: 'unreachable', error: 'timeout' } });
    expect(checks.filter((c) => !c.ok).map((c) => c.text)).toEqual(['Stuck: Mail', 'Nearly full: storage', 'Unreachable: timeout']);
    expect(checks[0].ok).toBe(false);
  });
  it('writes sizes', () => {
    expect([size(0), size(1023), size(1536), size(20 * 1024 * 1024)]).toEqual(['0 B', '1023 B', '1.5 kB', '20 MB']);
  });
  it('writes kinds as words and content indented', () => {
    expect([words('chatto.evt.v1.UserRoleAssignedEvent'), words('neighborhood_refresh'), words('')]).toEqual(['User role assigned', 'Neighborhood refresh', '']);
    expect([pretty('{"a":1}'), pretty('no')]).toEqual(['{\n  "a": 1\n}', 'no']);
  });
});

describe('a list read page by page', () => {
  const fetch = (calls) => async (filter, cursor) => {
    calls.push([filter.kind, cursor]);
    const at = Number(cursor || 0);
    return { items: [at, at + 1], cursor: at < 4 ? String(at + 2) : '', limited: at > 0 };
  };
  it('adds pages, and reads as many again', async () => {
    const calls = [];
    const store = pageStore(fetch(calls), { kind: 'a' });
    await store.refresh();
    expect(store.get()).toMatchObject({ items: [0, 1], cursor: '2', limited: false });
    await store.more();
    expect(store.get().items).toEqual([0, 1, 2, 3]);
    calls.length = 0;
    await store.refresh();
    expect([calls, store.get().items]).toEqual([[['a', ''], ['a', '2']], [0, 1, 2, 3]]);
  });
  it('starts over for another filter, and stops at the end', async () => {
    const calls = [];
    const store = pageStore(fetch(calls), { kind: 'a' });
    await store.more();
    expect(calls).toEqual([]);
    await store.filter({ kind: 'b' });
    await store.more(); await store.more(); await store.more();
    expect(calls.map((c) => c[1])).toEqual(['', '2', '4']);
  });
  it('keeps what it has when a read fails', async () => {
    let fail = false;
    const store = pageStore(async () => { if (fail) throw new Error('no'); return { items: [1], cursor: '' }; });
    await store.refresh(); fail = true; await store.refresh();
    expect(store.get()).toMatchObject({ items: [1], error: true });
  });
});
