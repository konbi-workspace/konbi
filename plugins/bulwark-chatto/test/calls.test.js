// Calls (M4): what Chat asks Chatto and the webmail, and what a room shows.
import { describe, expect, it, vi } from 'vitest';
import { NO_CALLS, activeCalls, callChanged, callState, callTitle, joinCall, refusal, roomCall, whoIsIn } from '../src/lib/calls.js';
import { permissions } from '../src/lib/actions.js';
import { parsePath, settingsPath } from '../src/lib/route.js';

const user = (id, displayName) => ({ id, login: id, displayName });

/** The webmail and Chatto, writing down what they are asked. */
function sides({ agree = { ticket: 'T' }, token = { token: 'tok', e2eeKey: 'key' }, joinFails, connectFails } = {}) {
  const asked = [];
  const note = (what, result) => vi.fn((...args) => { asked.push([what, ...args]); return typeof result === 'function' ? result() : Promise.resolve(result); });
  return {
    asked,
    calls: {
      prepare: note('prepare', agree), leave: note('webmail leave'),
      connect: note('connect', () => (connectFails ? Promise.reject(new Error('x')) : Promise.resolve())),
    },
    voice: {
      joinCall: note('join', () => (joinFails ? Promise.reject(joinFails) : Promise.resolve(true))),
      createCallToken: note('token', token), leaveCall: note('leave', true),
    },
  };
}
const join = (s, extra) => joinCall({ calls: s.calls, voice: s.voice, roomId: 'R', title: '#general', ...extra });

describe('joining a call', () => {
  it('asks the person first, then Chatto, then hands the webmail the token and key', async () => {
    const s = sides();
    expect(await join(s)).toBe('joined');
    expect(s.asked).toEqual([['prepare', { title: '#general' }], ['join', 'R'], ['token', 'R'], ['connect', 'T', { id: 'R', token: 'tok', key: 'key' }]]);
  });

  it('tells Chatto nothing when the person says no', async () => {
    const s = sides({ agree: null });
    expect(await join(s)).toBe('declined');
    expect(s.asked.map((a) => a[0])).toEqual(['prepare']);
  });

  it('leaves the call the webmail was in, before joining the next', async () => {
    const s = sides();
    await join(s, { previous: 'OLD' });
    expect(s.asked.slice(1, 3)).toEqual([['leave', 'OLD'], ['join', 'R']]);
    const same = sides();
    await join(same, { previous: 'R' });
    expect(same.asked.map((a) => a[0])).not.toContain('leave');
  });

  it('takes back what it began when Chatto refuses', async () => {
    const s = sides({ joinFails: Object.assign(new Error('no'), { code: 8 }) });
    await expect(join(s)).rejects.toThrow('This call is full.');
    expect(s.asked.slice(2)).toEqual([['webmail leave'], ['leave', 'R']]);
    await expect(join(sides({ token: null }))).rejects.toThrow('couldn’t be joined');
  });

  it('records the leave when the webmail can’t connect, and says nothing twice', async () => {
    const s = sides({ connectFails: true });
    expect(await join(s)).toBe('failed');
    expect(s.asked.at(-1)).toEqual(['leave', 'R']);
  });

  it('keeps a long title short', async () => {
    const s = sides();
    await join(s, { title: 'x'.repeat(100) });
    expect([...s.asked[0][1].title]).toHaveLength(80);
  });

  it('names the refusals', () => {
    expect([refusal({ code: 7 }), refusal({ code: 8 }), refusal(new Error('?'))]).toEqual(['You may not join calls here.', 'This call is full.', 'The call couldn’t be joined.']);
  });
});

describe('a call’s end', () => {
  it('is told to Chatto, unless the person is still in it elsewhere or joined another', async () => {
    const voice = { leaveCall: vi.fn(() => Promise.reject(new Error('gone'))) };
    for (const reason of ['left', 'removed', 'disconnected', 'failed', 'closed']) await callChanged(voice, { id: reason, status: 'ended', reason });
    for (const event of [{ id: 'R', status: 'ended', reason: 'elsewhere' }, { id: 'R', status: 'ended', reason: 'replaced' }, { id: 'R', status: 'connected' }, { status: 'ended' }]) await callChanged(voice, event);
    expect(voice.leaveCall.mock.calls.map((c) => c[0])).toEqual(['left', 'removed', 'disconnected', 'failed', 'closed']);
  });
});

describe('what a room shows', () => {
  const host = { available: true, call: null };
  const may = { callJoin: true, callStart: true };
  const active = { callId: 'C', people: [user('a', 'Alice')] };

  it('knows nothing of calls in a webmail without them', async () => {
    expect(await callState({})).toEqual(NO_CALLS);
    expect(await callState({ calls: { state: () => Promise.reject(new Error('permission')) } })).toEqual(NO_CALLS);
    expect(roomCall({ roomId: 'R', may, active, host: NO_CALLS })).toBeNull();
  });

  it('offers to start or join as the permissions allow', () => {
    expect(roomCall({ roomId: 'R', may, host })).toMatchObject({ join: true, mine: false });
    expect(roomCall({ roomId: 'R', may: { callJoin: true }, host })).toBeNull();
    expect(roomCall({ roomId: 'R', may: { callJoin: true }, active, host })).toMatchObject({ join: true });
    expect(roomCall({ roomId: 'R', may: {}, active, host })).toMatchObject({ join: false, active });
  });

  it('knows its own call', () => {
    expect(roomCall({ roomId: 'R', may, active, host: { available: true, call: { id: 'R' } } })).toMatchObject({ mine: true, join: false });
    expect(roomCall({ roomId: 'R', may: {}, host: { available: true, call: { id: 'R' } } })).toMatchObject({ mine: true });
  });

  it('reads the permissions and the calls', () => {
    expect(permissions({ permissions: [{ permission: 'call.join', granted: true }, { permission: 'call.start', granted: false }] })).toMatchObject({ callJoin: true, callStart: false });
    const rooms = activeCalls([{ callId: 'C', room: { id: 'R' }, participants: [{ user: user('a') }, {}] }, { callId: 'D', room: { id: 'S' }, participants: [] }]);
    expect([...rooms]).toEqual([['R', { callId: 'C', people: [user('a')] }]]);
    expect(activeCalls(undefined).size).toBe(0);
  });

  it('says who is in it, oneself last', () => {
    const people = [user('me', 'Me'), user('a', 'Alice'), user('b', 'Bob')];
    expect(whoIsIn(people, 'me')).toBe('Alice, Bob, you');
    expect(whoIsIn([...people, user('c', 'Cy'), user('d', 'Dee')], 'me')).toBe('Alice, Bob, Cy and 2 more');
  });

  it('titles the bar: who is in it, or with whom one is', () => {
    const active = { people: [user('me', 'Me'), user('a', 'Alice')] };
    expect(callTitle({ mine: false, active: { people: [user('a', 'Alice')] } }, 'me')).toBe('Call in progress · Alice');
    expect(callTitle({ mine: false, active }, 'me')).toBe('Call in progress · Alice, you');
    expect(callTitle({ mine: true, active }, 'me')).toBe('In a call with Alice');
    expect(callTitle({ mine: true, active: null }, 'me')).toBe('You are in this call');
  });

  it('has an address for its settings', () => {
    expect(settingsPath('voice')).toBe('settings/voice');
    expect(parsePath('settings/voice')).toMatchObject({ view: 'settings', tab: 'voice' });
  });
});
