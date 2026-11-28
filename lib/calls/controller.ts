// konbi: the one call the webmail can be in, and who asked for it.
//
// A plugin never opens the microphone on its own. It asks (`prepare`), the webmail asks
// the person, and only their "Join" gives the plugin a ticket; with it, the plugin hands
// over the call's token and key (`connect`). The call server is the webmail's setting
// (CHAT_CALLS_URL), never the plugin's.

import { create } from 'zustand';
import { callHooks } from '../plugin-hooks';
import { readPreferences, writePreferences, type MediaProblem } from './devices';
import { startCall, type CallSession } from './session';
import type { CallDeviceKind, CallEndReason, CallPreferences, CallSnapshot, CallSource } from './types';

/** How long a "Join" waits for the plugin's token. */
export const TICKET_MS = 60_000;

export type CallStatus = 'waiting' | 'joining' | 'connected' | 'reconnecting';

export interface CallPlugin { id: string; name: string }

export interface CallQuestion {
  plugin: CallPlugin;
  title: string;
}

export interface ActiveCall {
  plugin: CallPlugin;
  title: string;
  ticket: string;
  /** The plugin's own name for the call, from `connect`. */
  id: string | null;
  status: CallStatus;
  /** When it was connected, in ms. */
  since: number | null;
  choice: { microphone: boolean; camera: boolean };
}

export interface CallProblem { source: CallSource; problem: Exclude<MediaProblem, null>; at: number }

interface CallState {
  url: string | null;
  question: CallQuestion | null;
  call: ActiveCall | null;
  snapshot: CallSnapshot | null;
  /** The call's pictures are shown over the app. */
  expanded: boolean;
  /** The person chose that: pictures arriving don't open it again. */
  expandedByHand: boolean;
  settingsOpen: boolean;
  preferences: CallPreferences | null;
  problem: CallProblem | null;
  /** The last call's end, for the screen to say. */
  ended: { reason: CallEndReason; title: string; at: number } | null;
}

const IDLE: Omit<CallState, 'url' | 'preferences' | 'ended'> = {
  question: null, call: null, snapshot: null, expanded: false, expandedByHand: false, settingsOpen: false, problem: null,
};

export const useCallStore = create<CallState>(() => ({ ...IDLE, url: null, preferences: null, ended: null }));

const state = () => useCallStore.getState();
const patch = useCallStore.setState;

let answer: ((value: { ticket: string } | null) => void) | null = null;
let session: CallSession | null = null;
let expiry: ReturnType<typeof setTimeout> | null = null;

export function configureCalls(url: string | null): void {
  if (state().url !== url) patch({ url });
}

function tell(call: ActiveCall, status: CallStatus | 'ended', reason?: CallEndReason): void {
  if (!call.id) return;
  void callHooks.onCallChange.emitTo(call.plugin.id, { id: call.id, status, ...(reason ? { reason } : {}) });
}

/** Ends the call, whatever state it is in. */
export function endCall(reason: CallEndReason = 'left'): void {
  const { call } = state();
  if (expiry) clearTimeout(expiry);
  expiry = null;
  const leaving = session;
  session = null;
  if (leaving) void leaving.leave();
  if (!call) return;
  patch({ call: null, snapshot: null, expanded: false, expandedByHand: false, problem: null, ended: { reason, title: call.title, at: Date.now() } });
  tell(call, 'ended', reason);
}

// ─── The question ────────────────────────────────────────────

export function prepareCall(plugin: CallPlugin, title: string): Promise<{ ticket: string } | null> {
  if (!state().url) throw new Error('calls.prepare: calls are not set up on this server');
  if (state().question) throw new Error('calls.prepare: a call question is already open');
  return new Promise((resolve) => {
    answer = resolve;
    patch({ question: { plugin, title }, settingsOpen: false });
  });
}

function answerQuestion(value: { ticket: string } | null): void {
  const resolve = answer;
  answer = null;
  patch({ question: null });
  resolve?.(value);
}

export const declineCall = () => answerQuestion(null);

export function acceptCall(choice: { microphone: boolean; camera: boolean }): void {
  const { question } = state();
  if (!question) return;
  endCall('replaced');
  const ticket = crypto.randomUUID();
  const call: ActiveCall = { plugin: question.plugin, title: question.title, ticket, id: null, status: 'waiting', since: null, choice };
  patch({ call, ended: null });
  expiry = setTimeout(() => {
    if (state().call?.ticket === ticket && state().call?.status === 'waiting') endCall('failed');
  }, TICKET_MS);
  answerQuestion({ ticket });
}

// ─── The call ────────────────────────────────────────────────

export async function connectCall(plugin: CallPlugin, ticket: string, join: { id: string; token: string; key: string }): Promise<void> {
  const { call, url } = state();
  if (!url || !call || call.plugin.id !== plugin.id || call.ticket !== ticket || call.status !== 'waiting') {
    throw new Error('calls.connect: no one agreed to join this call, or too long ago');
  }
  if (expiry) clearTimeout(expiry);
  expiry = null;
  const joining: ActiveCall = { ...call, id: join.id, status: 'joining' };
  patch({ call: joining });
  tell(joining, 'joining');
  const mine = () => state().call?.ticket === ticket;
  const status = (next: CallStatus) => {
    const now = state().call;
    if (!now || now.ticket !== ticket || now.status === next) return;
    const updated = { ...now, status: next, since: now.since ?? (next === 'connected' ? Date.now() : null) };
    patch({ call: updated });
    tell(updated, next);
  };
  let started: CallSession;
  let ready = false;
  try {
    started = await startCall({
      url,
      token: join.token,
      key: join.key,
      preferences: readPreferences(),
      ...call.choice,
      onChange: (snapshot) => {
        if (!mine()) return;
        const { expandedByHand, expanded } = state();
        // Pictures open the call's view, once, unless the person has decided.
        const open = !expandedByHand && !expanded && snapshot.videos.length > 0;
        patch({ snapshot, ...(open ? { expanded: true } : {}) });
        if (!ready) status('connected');
        ready = true;
      },
      onReconnecting: (reconnecting) => status(reconnecting ? 'reconnecting' : 'connected'),
      onEnd: (reason) => { if (mine()) { session = null; endCall(reason); } },
      onProblem: (source, problem) => { if (mine()) patch({ problem: { source, problem, at: Date.now() } }); },
    });
  } catch (error) {
    if (mine()) endCall('failed');
    throw new Error(`calls.connect: ${error instanceof Error ? error.message : 'the call could not be joined'}`);
  }
  // Left, or replaced, while it was connecting.
  if (!mine()) { void started.leave(); return; }
  session = started;
  status('connected');
}

/** The plugin's own call, or its question, ends. Others' are left alone. */
export function leaveByPlugin(pluginId: string): void {
  if (state().question?.plugin.id === pluginId) declineCall();
  if (state().call?.plugin.id === pluginId) endCall('left');
}

export function callStateFor(pluginId: string): { available: boolean; call: { id: string | null; status: CallStatus } | null } {
  const { url, call } = state();
  return { available: !!url, call: call && call.plugin.id === pluginId ? { id: call.id, status: call.status } : null };
}

export const setCallMedia = (source: CallSource, on: boolean) => session?.set(source, on) ?? Promise.resolve();
export const enableCallSound = () => session?.enableSound() ?? Promise.resolve();

export function setExpanded(expanded: boolean): void {
  if (state().call) patch({ expanded, expandedByHand: true });
}

export function openCallSettings(): void {
  if (!state().url) throw new Error('calls.settings: calls are not set up on this server');
  patch({ settingsOpen: true, preferences: readPreferences() });
}
export const closeCallSettings = () => patch({ settingsOpen: false });

/** Saves a choice, and moves the running call to it. */
export function choosePreferences(change: Partial<CallPreferences>): void {
  const preferences = { ...readPreferences(), ...change };
  writePreferences(preferences);
  patch({ preferences });
  for (const kind of ['microphone', 'camera', 'speaker'] satisfies CallDeviceKind[]) {
    if (kind in change) void session?.switchDevice(kind, preferences[kind]);
  }
}

/** For tests. */
export function resetCalls(): void {
  if (expiry) clearTimeout(expiry);
  expiry = null;
  session = null;
  answer = null;
  patch({ ...IDLE, url: null, preferences: null, ended: null });
}
