// Calls (SPEC 6.4): Chat asks Chatto, the webmail shows the call. The camera, the
// microphone and the connection are the webmail's (api.calls, SPEC 10 K2); Chat brings
// each call's token and end-to-end key, and tells Chatto when one joins and leaves.
import { tr } from './i18n.js';

/** What `api.calls.state()` says, also where the webmail knows no calls. */
export const NO_CALLS = { available: false, call: null };

export const callState = (api) => (api.calls ? api.calls.state().catch(() => NO_CALLS) : Promise.resolve(NO_CALLS));

const MOST_TITLE = 80;
const short = (title) => {
  const letters = [...title];
  return letters.length > MOST_TITLE ? `${letters.slice(0, MOST_TITLE - 1).join('')}…` : title;
};

/** Chatto's calls by room: { callId, people: [user] }. `calls`: the library's active calls. */
export function activeCalls(calls) {
  const rooms = new Map();
  for (const call of calls ?? []) {
    const people = (call.participants ?? []).map((p) => p.user).filter(Boolean);
    if (call.room?.id && people.length) rooms.set(call.room.id, { callId: call.callId, people });
  }
  return rooms;
}

/** "Alice, Bob and 3 more": who is in a call, `viewerId` as "you" and last. */
export function whoIsIn(people, viewerId, most = 3) {
  const names = people.filter((p) => p.id !== viewerId).map((p) => p.displayName || p.login || tr('Someone'));
  if (people.some((p) => p.id === viewerId)) names.push('you');
  const shown = names.slice(0, most);
  const more = names.length - shown.length;
  return more ? tr('{0} and {1} more', shown.join(', '), more) : shown.join(', ');
}

/** The words of a room's call bar. `call`: as `roomCall` says. */
export function callTitle({ mine, active }, viewerId) {
  const people = active?.people ?? [];
  if (!mine) return tr('Call in progress · {0}', whoIsIn(people, viewerId));
  const others = people.filter((p) => p.id !== viewerId);
  return others.length ? tr('In a call with {0}', whoIsIn(others, viewerId)) : tr('You are in this call');
}

/**
 * What a room shows of calls. `may`: the viewer's permissions there; `active`: its call;
 * `host`: what the webmail says. Returns null where there is nothing to show.
 */
export function roomCall({ roomId, may, active, host }) {
  if (!host?.available) return null;
  const mine = host.call?.id === roomId;
  const mayJoin = !!may?.callJoin && (!!active || !!may?.callStart);
  if (!active && !mine && !mayJoin) return null;
  return { mine, active: active ?? null, join: !mine && mayJoin };
}

/** Why Chatto refused. */
export function refusal(error) {
  // ConnectError codes.
  if (error?.code === 7) return tr('You may not join calls here.');
  if (error?.code === 8) return tr('This call is full.');
  return tr('The call couldn’t be joined.');
}

/**
 * Joins a room's call. `previous`: the room whose call the webmail is in. Resolves to
 * 'joined', 'declined' (the person said no) or 'failed' (the webmail said why); throws
 * what Chatto refused.
 */
export async function joinCall({ calls, voice, roomId, title, previous }) {
  // The webmail asks first. Until then Chatto hears nothing.
  const agreed = await calls.prepare({ title: short(title) });
  if (!agreed) return 'declined';
  if (previous && previous !== roomId) await voice.leaveCall(previous).catch(() => {});
  let token;
  try {
    await voice.joinCall(roomId);
    token = await voice.createCallToken(roomId);
    if (!token) throw new Error('no token');
  } catch (error) {
    await calls.leave().catch(() => {});
    await voice.leaveCall(roomId).catch(() => {});
    throw new Error(refusal(error));
  }
  try {
    await calls.connect(agreed.ticket, { id: roomId, token: token.token, key: token.e2eeKey });
  } catch {
    await voice.leaveCall(roomId).catch(() => {});
    return 'failed';
  }
  return 'joined';
}

/**
 * The webmail's word on a call's change. When it ended here, Chatto is told. Not when
 * the person joined it elsewhere (they are still in it), nor when another took its place:
 * joining that one told Chatto first, and may be the same room again.
 */
export function callChanged(voice, event) {
  if (event?.status !== 'ended' || !event.id || event.reason === 'elsewhere' || event.reason === 'replaced') return Promise.resolve();
  return voice.leaveCall(event.id).catch(() => {});
}
