// What may be done with a message, and to which message it is done. The rules follow
// Chatto 0.6.0's client; the server checks every one of them again. No React.
import { mapDirectoryRoom } from '@chatto/client/api/roomDirectory';
import { RoomThreadingMode as Threading } from '@chatto/client/util/roomThreading';

export { Threading };

/** A room's permissions as flags. */
export function permissions(viewerState) {
  const granted = new Set((viewerState?.permissions ?? []).filter((p) => p.granted).map((p) => p.permission));
  return {
    // Before the room's state is known, nothing is held back: the server decides.
    post: !viewerState || granted.has('message.post'), thread: granted.has('message.post-in-thread'),
    attach: granted.has('message.attach'), react: granted.has('message.react'), manage: granted.has('message.manage'), echo: granted.has('message.echo'),
    unhurried: granted.has('message.manage') || granted.has('room.manage'),
    pin: granted.has('message.pin'),
    callJoin: granted.has('call.join'), callStart: granted.has('call.start'),
  };
}

const grants = (entry, permission) => !!entry?.viewerState?.permissions?.some((p) => p.permission === permission && p.granted);

/**
 * A room's permissions and rules, from the library's retained room (its room list leaves
 * the rules out).
 */
export function roomRules(entry) {
  const room = entry?.room ? mapDirectoryRoom(entry) : null;
  return {
    may: permissions(entry?.viewerState),
    threading: room?.threadingMode ?? Threading.ENABLED,
    slowUntil: room?.slowModeNextPostAt ?? null,
    membership: room?.showMembershipEvents !== false,
    invite: !!room?.canInvite,
    editNotice: !!room?.canManageNotice,
    configure: grants(entry, 'room.manage'),
    remove: grants(entry, 'room.remove-member'),
  };
}

/**
 * The ids a message's actions go to. A thread reply shown in the room (an "echo") is
 * edited as the reply, and its thread is the reply's.
 */
export function references(event) {
  const payload = event.event;
  const echo = !!payload.echoOfEventId;
  return {
    echo,
    editId: echo ? payload.echoOfEventId : event.id,
    threadId: echo ? (payload.echoFromThreadRootEventId ?? null) : (payload.threadRootEventId || event.id),
  };
}

/**
 * context: { viewerId, may (permissions()), editWindowSeconds, threading, inThread, now }
 * Returns { react, reply, thread, edit, delete }.
 */
export function actionsFor(event, { viewerId, may, editWindowSeconds = 0, threading = Threading.ENABLED, inThread = false, now = Date.now() }) {
  const payload = event.event;
  const none = { react: false, reply: false, thread: false, edit: false, delete: false };
  if (event.pending || payload.kind !== 'messagePosted') return none;
  const { echo, threadId } = references(event);
  const off = threading === Threading.DISABLED;
  const root = !echo && !payload.threadRootEventId;
  const mayThread = payload.canReplyInThread ?? may.thread;
  const hasThread = root && payload.replyCount > 0;
  const thread = !inThread && (echo ? !off && !!threadId : root && (off ? hasThread : mayThread || hasThread));
  if (payload.deletedAt || (payload.body == null && !payload.attachments?.length)) return { ...none, thread: thread && hasThread };
  const author = event.actorId === viewerId;
  return {
    react: may.react,
    // In a room that answers only in threads, a room message is answered in its thread.
    reply: inThread ? !off && mayThread : !echo && may.post && threading !== Threading.REQUIRED,
    thread,
    edit: may.manage || (author && now - Date.parse(event.createdAt) < editWindowSeconds * 1000),
    delete: author || may.manage,
  };
}

/** Seconds still to wait before writing in a slow room. */
export function slowWait(nextPostAt, may, now = Date.now()) {
  if (!nextPostAt || may.unhurried) return 0;
  return Math.max(0, Math.ceil((Date.parse(nextPostAt) - now) / 1000));
}
