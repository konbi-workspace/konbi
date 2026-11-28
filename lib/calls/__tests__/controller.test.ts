// konbi: the rules of the webmail's one call (lib/calls/controller.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startCall, type CallSessionOptions } from '../session';
import { callHooks } from '../../plugin-hooks';
import {
  acceptCall, callStateFor, choosePreferences, configureCalls, connectCall, declineCall, endCall, leaveByPlugin,
  openCallSettings, prepareCall, resetCalls, setCallMedia, setExpanded, TICKET_MS, useCallStore,
} from '../controller';
import type { CallSnapshot } from '../types';

vi.mock('../session', () => ({ startCall: vi.fn() }));

const URL = 'wss://calls.example.com';
const chat = { id: 'chat', name: 'Chat' };
const other = { id: 'other', name: 'Other' };
const snapshot = (videos: number = 0): CallSnapshot => ({
  people: [{ id: 'me', name: 'Me', self: true, microphone: true, speaking: false, quality: 'good' }],
  videos: Array.from({ length: videos }, (_, i) => ({ key: `me:${i}`, personId: 'me', source: 'camera' as const, track: { attach: vi.fn(), detach: vi.fn() } })),
  enabled: { microphone: true, camera: false, screen: false },
  allowed: { microphone: true, camera: true, screen: true },
  soundBlocked: false,
  undecryptable: false,
});

let options: CallSessionOptions;
const session = { set: vi.fn(async () => {}), switchDevice: vi.fn(async () => {}), enableSound: vi.fn(async () => {}), leave: vi.fn(async () => {}) };
const heard: unknown[] = [];
const others: unknown[] = [];
let stops: { dispose: () => void }[] = [];

beforeEach(() => {
  resetCalls();
  vi.clearAllMocks();
  localStorage.clear();
  heard.length = 0;
  others.length = 0;
  stops = [
    callHooks.onCallChange.register('chat', (event: unknown) => { heard.push(event); }),
    callHooks.onCallChange.register('other', (event: unknown) => { others.push(event); }),
  ];
  vi.mocked(startCall).mockImplementation(async (given) => { options = given; return session; });
  configureCalls(URL);
});
afterEach(() => {
  stops.forEach((s) => s.dispose());
  vi.useRealTimers();
});

async function join(plugin = chat, id = 'room-1') {
  const asked = prepareCall(plugin, '#general');
  acceptCall({ microphone: true, camera: false });
  const { ticket } = (await asked)!;
  await connectCall(plugin, ticket, { id, token: 'token', key: 'key' });
  return ticket;
}

describe('asking', () => {
  it('needs a call server', () => {
    configureCalls(null);
    expect(() => prepareCall(chat, '#general')).toThrow(/not set up/);
    expect(() => openCallSettings()).toThrow(/not set up/);
    expect(callStateFor('chat')).toEqual({ available: false, call: null });
  });

  it('gives a ticket only when the person joins', async () => {
    const asked = prepareCall(chat, '#general');
    expect(useCallStore.getState().question).toMatchObject({ title: '#general', plugin: chat });
    declineCall();
    expect(await asked).toBeNull();
    expect(useCallStore.getState()).toMatchObject({ question: null, call: null });
    expect(startCall).not.toHaveBeenCalled();
  });

  it('asks one thing at a time', () => {
    void prepareCall(chat, '#general');
    expect(() => prepareCall(other, 'x')).toThrow(/already open/);
  });

  it('refuses to connect without that agreement', async () => {
    const join = { id: 'room-1', token: 't', key: 'k' };
    await expect(connectCall(chat, 'made-up', join)).rejects.toThrow(/no one agreed/);
    const asked = prepareCall(chat, '#general');
    acceptCall({ microphone: true, camera: false });
    const { ticket } = (await asked)!;
    await expect(connectCall(other, ticket, join)).rejects.toThrow(/no one agreed/);
    await expect(connectCall(chat, 'made-up', join)).rejects.toThrow(/no one agreed/);
    await connectCall(chat, ticket, join);
    // Once.
    await expect(connectCall(chat, ticket, join)).rejects.toThrow(/no one agreed/);
    expect(startCall).toHaveBeenCalledTimes(1);
  });

  it('lets the agreement lapse', async () => {
    vi.useFakeTimers();
    const asked = prepareCall(chat, '#general');
    acceptCall({ microphone: true, camera: false });
    const { ticket } = (await asked)!;
    vi.advanceTimersByTime(TICKET_MS + 1);
    expect(useCallStore.getState().call).toBeNull();
    await expect(connectCall(chat, ticket, { id: 'r', token: 't', key: 'k' })).rejects.toThrow(/no one agreed/);
  });
});

describe('the call', () => {
  it('connects to the server of the setting, with what the person chose', async () => {
    await join();
    expect(options).toMatchObject({ url: URL, token: 'token', key: 'key', microphone: true, camera: false });
    expect(useCallStore.getState().call).toMatchObject({ id: 'room-1', status: 'connected' });
    expect(useCallStore.getState().call!.since).toBeGreaterThan(0);
    expect(callStateFor('chat')).toEqual({ available: true, call: { id: 'room-1', status: 'connected' } });
    expect(callStateFor('other')).toEqual({ available: true, call: null });
    expect(heard).toEqual([{ id: 'room-1', status: 'joining' }, { id: 'room-1', status: 'connected' }]);
    expect(others).toEqual([]);
  });

  it('shows a lost and found connection', async () => {
    await join();
    options.onReconnecting(true);
    expect(useCallStore.getState().call!.status).toBe('reconnecting');
    options.onReconnecting(false);
    expect(heard.slice(2)).toEqual([{ id: 'room-1', status: 'reconnecting' }, { id: 'room-1', status: 'connected' }]);
  });

  it('opens the pictures when the first arrives, unless the person decided', async () => {
    await join();
    options.onChange(snapshot());
    expect(useCallStore.getState().expanded).toBe(false);
    options.onChange(snapshot(1));
    expect(useCallStore.getState().expanded).toBe(true);
    setExpanded(false);
    options.onChange(snapshot(2));
    expect(useCallStore.getState().expanded).toBe(false);
  });

  it('ends when the person leaves, and tells the plugin', async () => {
    await join();
    await setCallMedia('camera', true);
    expect(session.set).toHaveBeenCalledWith('camera', true);
    endCall();
    expect(session.leave).toHaveBeenCalled();
    expect(useCallStore.getState()).toMatchObject({ call: null, snapshot: null, ended: { reason: 'left' } });
    expect(heard.at(-1)).toEqual({ id: 'room-1', status: 'ended', reason: 'left' });
  });

  it('ends when the server ends it', async () => {
    await join();
    options.onEnd('removed');
    expect(useCallStore.getState().call).toBeNull();
    expect(heard.at(-1)).toEqual({ id: 'room-1', status: 'ended', reason: 'removed' });
  });

  it('keeps one call: joining another leaves the first', async () => {
    await join();
    await join(other, 'room-2');
    expect(session.leave).toHaveBeenCalledTimes(1);
    expect(heard.at(-1)).toEqual({ id: 'room-1', status: 'ended', reason: 'replaced' });
    expect(useCallStore.getState().call).toMatchObject({ plugin: other, id: 'room-2' });
  });

  it('only the call’s own plugin may leave it', async () => {
    await join();
    leaveByPlugin('other');
    expect(useCallStore.getState().call).not.toBeNull();
    leaveByPlugin('chat');
    expect(useCallStore.getState().call).toBeNull();
  });

  it('says when it can’t be joined', async () => {
    vi.mocked(startCall).mockRejectedValueOnce(new Error('no route'));
    await expect(join()).rejects.toThrow('calls.connect: no route');
    expect(useCallStore.getState()).toMatchObject({ call: null, ended: { reason: 'failed' } });
    expect(heard.at(-1)).toEqual({ id: 'room-1', status: 'ended', reason: 'failed' });
  });

  it('drops a connection that arrives after the person left', async () => {
    let arrive!: () => void;
    vi.mocked(startCall).mockImplementationOnce(() => new Promise((resolve) => { arrive = () => resolve(session); }));
    const joined = join();
    await vi.waitFor(() => expect(useCallStore.getState().call?.status).toBe('joining'));
    endCall();
    arrive();
    await joined;
    expect(session.leave).toHaveBeenCalled();
    expect(useCallStore.getState().call).toBeNull();
  });
});

describe('devices', () => {
  it('saves a choice and moves the running call to it', async () => {
    await join();
    choosePreferences({ microphone: 'mic-2' });
    expect(session.switchDevice).toHaveBeenCalledExactlyOnceWith('microphone', 'mic-2');
    openCallSettings();
    expect(useCallStore.getState().preferences).toMatchObject({ microphone: 'mic-2' });
    choosePreferences({ joinMuted: true });
    expect(session.switchDevice).toHaveBeenCalledTimes(1);
  });
});
