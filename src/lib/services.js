// What conversations share while the frame lives: messages on their way, drafts, who is
// typing, and the colleagues' mail addresses (for their colours, as in Mail).
import { createMessageAPI } from '@chatto/client/api/messages';
import { createReadStateAPI } from '@chatto/client/api/readState';
import { createMemberDirectoryAPI } from '@chatto/client/api/memberDirectory';
import { createReactionAPI } from '@chatto/client/api/reactions';
import { createRoomCommandAPI } from '@chatto/client/api/rooms';
import { createThreadAPI } from '@chatto/client/api/threads';
import { createDrafts } from './drafts.js';
import { createOutbox } from './outbox.js';
import { createTyping } from './typing.js';

const made = new WeakMap();

function signal() {
  const listeners = new Set();
  return { subscribe(l) { listeners.add(l); return () => listeners.delete(l); }, emit() { listeners.forEach((l) => l()); } };
}

/** `loadPeople()` resolves to { login: mail address }. */
export function conversationServices(server, { storage, loadPeople }) {
  if (made.has(server)) return made.get(server);
  const messages = server.connection.getAPI(createMessageAPI);
  const outbox = createOutbox({
    prepare: ({ roomId, body, threadRootEventId, inReplyTo, alsoSendToChannel, createThread }) =>
      messages.prepareMessage({ roomId, body, threadRootEventId, inReplyTo, alsoSendToChannel, createThread }),
    // The live connection brings it too; showing the answer at once leaves no gap.
    onSent: (item, result) => {
      if (!result?.event) return;
      const store = item.threadRootEventId ? server.rooms.thread(item.roomId, item.threadRootEventId) : server.rooms.messages(item.roomId);
      store.ingestEvent(result.event);
    },
  });
  const typing = createTyping({ viewerId: () => server.viewerId });
  const typed = signal();
  server.onEvent((event) => { if (typing.take(event)) typed.emit(); });

  const people = { addresses: {}, ...signal() };
  Promise.resolve(loadPeople()).then((addresses) => { people.addresses = addresses ?? {}; people.emit(); })
    .catch(() => {});                                     // initials and colours follow the login then

  const services = {
    outbox, typing, typed, people, messages,
    readState: server.connection.getAPI(createReadStateAPI),
    reactions: server.connection.getAPI(createReactionAPI),
    threads: server.connection.getAPI(createThreadAPI),
    rooms: server.connection.getAPI(createRoomCommandAPI),
    directory: server.connection.getAPI(createMemberDirectoryAPI),
    drafts: createDrafts(storage, server.viewerId),
    // The conversation open last, to open it again.
    last: {
      get: () => Promise.resolve(storage?.get(`last:${server.viewerId}`)).catch(() => null),
      set: (path) => { Promise.resolve(storage?.set(`last:${server.viewerId}`, path)).catch(() => {}); },
    },
  };
  made.set(server, services);
  return services;
}
