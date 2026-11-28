// What conversations share while the frame lives: messages on their way, drafts, who is
// typing, and the colleagues' mail addresses (for their colours, as in Mail).
import { createAccountAPI } from '@chatto/client/api/account';
import { createUserAPI } from '@chatto/client/api/users';
import { createVoiceCallAPI } from '@chatto/client/api/voiceCalls';
import { createAttachmentAPI } from '@chatto/client/api/attachments';
import { createBotAPI } from '@chatto/client/api/bots';
import { createLinkPreviewAPI } from '@chatto/client/api/linkPreviews';
import { createMessageAPI } from '@chatto/client/api/messages';
import { createRoomInvitationAPI } from '@chatto/client/api/roomInvitations';
import { createReadStateAPI } from '@chatto/client/api/readState';
import { createMemberDirectoryAPI } from '@chatto/client/api/memberDirectory';
import { createReactionAPI } from '@chatto/client/api/reactions';
import { createRoomCommandAPI } from '@chatto/client/api/rooms';
import { createThreadAPI } from '@chatto/client/api/threads';
import { createMessageSearchAPI } from '@chatto/client/api/messageSearch';
import { createPermissionAPI } from '@chatto/client/api/permissions';
import { createRoleAPI } from '@chatto/client/api/roles';
import { createPresenceAPI } from '@chatto/client/api/presence';
import { deleteCustomStatus, setCustomStatus } from '@chatto/client/api/userStatus';
import { createDrafts } from './drafts.js';
import { createLayoutAPI, layoutStore, listStore, pageStore } from './admin.js';
import { createServerAdminAPI } from './admin-server.js';
import { createPeopleAPI, memberStore } from './admin-people.js';
import { createAssets, createFileDrafts } from './files.js';
import { dismissals } from './notice.js';
import { createOutbox } from './outbox.js';
import { availability } from './search.js';
import { recents } from './switcher.js';
import { createAvatars } from './avatars.js';
import { composerPrefs } from './preferences.js';
import { pinsSeen } from './pins.js';
import { createSeen } from './seen.js';
import { trackPresence } from './status.js';
import { createTyping } from './typing.js';

const made = new WeakMap();

function signal() {
  const listeners = new Set();
  return { subscribe(l) { listeners.add(l); return () => listeners.delete(l); }, emit(value) { listeners.forEach((l) => l(value)); } };
}

const CONTAIN = 1;                                        // Chatto's ImageFitMode
const SMALL = { width: 720, height: 560, fit: CONTAIN };
/** The writes of one's own custom status, as a factory the library's connection takes. */
const statusAPI = (config) => ({ set: (input) => setCustomStatus(config, input), clear: () => deleteCustomStatus(config) });

/** `loadPeople()`: lib/transport.js `people`; `origin` and `read`: lib/files.js. */
export function conversationServices(server, { storage, loadPeople, origin, read }) {
  if (made.has(server)) return made.get(server);
  const messages = server.connection.getAPI(createMessageAPI);
  const attachments = server.connection.getAPI(createAttachmentAPI);
  const previews = server.connection.getAPI(createLinkPreviewAPI);
  const assets = createAssets({ origin, read });
  /** A new signed address for one of a file's versions (`field` as the library names it). */
  const freshUrl = async (roomId, fileId, field) => (await attachments.refreshAssetUrls(roomId, [fileId], SMALL)).get(fileId)?.[field]?.url ?? null;
  const outbox = createOutbox({
    prepare: ({ roomId, body, threadRootEventId, inReplyTo, alsoSendToChannel, createThread, files, linkPreviewToken }, onProgress) => {
      const sent = new Map();                             // file -> bytes the server has
      const total = (files ?? []).reduce((sum, f) => sum + f.file.size, 0);
      return messages.prepareMessage({ roomId, body, threadRootEventId, inReplyTo, alsoSendToChannel, createThread, linkPreviewToken,
        attachments: files?.map((f) => f.file),
        attachmentDescriptions: files?.filter((f) => f.description).map((f) => ({ file: f.file, description: f.description })),
        onAttachmentUploadUpdate: (update) => {
          if (update.phase === 'failed') return;
          sent.set(update.file, update.phase === 'uploaded' ? update.file.size : update.committedBytes);
          onProgress?.([...sent.values()].reduce((a, b) => a + b, 0) / total);
        } });
    },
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

  const people = { addresses: {}, web: null, ...signal() };
  Promise.resolve(loadPeople()).then((read) => { people.addresses = read?.people ?? {}; people.web = read?.web ?? null; people.emit(); })
    .catch(() => {});                                     // initials and colours follow the login then

  const presence = trackPresence(server.connection.getAPI(createPresenceAPI), server.viewerId);
  // Another device changed the choice.
  server.onEvent((event) => { if (event?.event?.case === 'viewerPresencePreferenceChanged') presence.refresh(); });
  const search = server.connection.getAPI(createMessageSearchAPI);

  const layout = server.connection.getAPI(createLayoutAPI);
  const members = server.connection.getAPI(createPeopleAPI);
  const roles = server.connection.getAPI(createRoleAPI);
  const commands = server.connection.getAPI(createRoomCommandAPI);
  const bots = server.connection.getAPI(createBotAPI);
  const admin = server.connection.getAPI(createServerAdminAPI);

  const services = {
    layout,
    adminRooms: layoutStore(layout),
    members,
    adminMembers: memberStore(members),
    roles,
    adminRoles: listStore(roles, 'catalog', () => roles.listAdminRoles()),
    permissions: server.connection.getAPI(createPermissionAPI),
    adminSuspensions: listStore(commands, 'found', () => commands.listSuspensions()),
    bots,
    adminBots: listStore(bots, 'found', () => bots.listBots({ limit: 100, offset: 0 })),
    admin,
    adminCodes: listStore(admin, 'found', () => admin.codes()),
    adminEvents: pageStore((filter, before) => admin.events({ ...filter, actor: filter.actor?.id, before })
      .then((r) => ({ items: r.entries, cursor: r.older ? r.cursor : '', limited: r.limited }))),
    adminJobs: pageStore((filter, cursor) => admin.jobs(filter.status, cursor).then((r) => ({ items: r.jobs, cursor: r.cursor })), { status: '0' }),
    presence,
    pinsSeen: pinsSeen(storage, { viewerId: server.viewerId }),
    notices: dismissals(storage, server.viewerId),
    invitations: server.connection.getAPI(createRoomInvitationAPI),
    // A message asked for again while its address is already the open one.
    jumps: signal(),
    customStatus: server.connection.getAPI(statusAPI),
    seen: createSeen((id) => server.notifications.markRead(id)),
    /** Whether the server can search messages. */
    canSearch: () => search.getStatus().then((s) => availability(s.state) === 'ready', () => false),
    search,
    recents: recents(storage, server.viewerId),
    avatars: createAvatars(assets),
    composer: composerPrefs(storage, server.viewerId),
    account: server.connection.getAPI(createAccountAPI),
    profile: server.connection.getAPI(createUserAPI),
    voice: server.connection.getAPI(createVoiceCallAPI),
    outbox, typing, typed, people, messages, attachments, assets, freshUrl,
    fetchPreview: (url) => previews.fetchLinkPreview(url),
    fileDrafts: createFileDrafts({ limits: () => ({ maxUploadSize: server.serverInfo.maxUploadSize, videoProcessingEnabled: server.serverInfo.videoProcessingEnabled }) }),
    /** A file as it was sent. */
    async original(roomId, file) {
      try { return await assets.bytes(file.assetUrl?.url ?? ''); } catch (error) {
        const next = await freshUrl(roomId, file.id, 'assetUrl');
        if (!next) throw error;
        return assets.bytes(next);
      }
    },
    readState: server.connection.getAPI(createReadStateAPI),
    reactions: server.connection.getAPI(createReactionAPI),
    threads: server.connection.getAPI(createThreadAPI),
    rooms: commands,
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
