// Administration (SPEC 8, M5): what Chatto lets this person manage, its room layout
// calls, and the rules of its forms. The server enforces every one of them.
import { createChattoClient } from '@chatto/client/api/connect';
import { updateMask } from '@chatto/client/api/updateMask';
import { normalizeRoomThreadingMode, RoomThreadingMode as Threading } from '@chatto/client/util/roomThreading';
// The library publishes no path to its generated services.
import { AdminRoomLayoutService } from '../../node_modules/@chatto/client/api-types/src/chatto/admin/v1/room_layout_connect.js';
import { tr } from './i18n.js';

const CHANNEL = 1;                                        // Chatto's RoomKind

function toRoom(room) {
  return {
    kind: 'room', id: room.id, name: room.name, description: room.description ?? '', archived: !!room.archived,
    universal: !!room.universal, slow: room.slowModeSeconds ?? 0, threadSlow: room.threadSlowModeSeconds,
    threading: normalizeRoomThreadingMode(CHANNEL, room.threadingMode), events: room.showMembershipEvents,
  };
}
const toLink = (link) => ({ kind: 'link', id: link.id, label: link.label, url: link.url });
const toItem = ({ item }) => (item?.case === 'room' ? toRoom(item.value) : item?.case === 'sidebarLink' ? toLink(item.value) : null);
const toGroup = (group) => ({
  id: group.id, name: group.name, description: group.description ?? '', mayCreate: !!group.canCreateRoom,
  items: (group.items ?? []).map(toItem).filter(Boolean),
});
const reference = ({ kind, id }) => ({ item: { case: kind === 'room' ? 'roomId' : 'sidebarLinkId', value: id } });

/** The sidebar's layout, as those who manage it see it: archived rooms too. */
export function createLayoutAPI(config) {
  const client = createChattoClient(AdminRoomLayoutService, config);
  return {
    groups: async () => (await client.listRoomGroups({})).groups.map(toGroup),
    /** { ...group, manage } or null. */
    async group(groupId) {
      const res = await client.getRoomGroup({ groupId });
      return res.group ? { ...toGroup(res.group), manage: res.viewerCanManageGroup } : null;
    },
    /** { ...room, manage } or null. */
    async room(roomId) {
      const res = await client.getRoom({ roomId });
      return res.room ? { ...toRoom(res.room), manage: res.viewerCanManageRoom } : null;
    },
    createGroup: async ({ name, description }) => toGroup((await client.createRoomGroup({ name, description })).group),
    updateGroup: (groupId, change) => client.updateRoomGroup({ groupId, ...change, updateMask: updateMask(change, ['name', 'description']) }),
    deleteGroup: (groupId) => client.deleteRoomGroup({ groupId }),
    /** Before `beforeGroupId`; without one, last. */
    moveGroup: (groupId, beforeGroupId) => client.moveRoomGroup({ groupId, beforeGroupId }),
    /** A room or link into a group, before `before`; without one, last. */
    moveItem: (item, groupId, before) => client.moveSidebarItem({ item: reference(item), groupId, before: before ? reference(before) : undefined }),
    createLink: ({ groupId, label, url }) => client.createSidebarLink({ groupId, label, url }),
    updateLink: (linkId, change) => client.updateSidebarLink({ linkId, ...change, updateMask: updateMask(change, ['label', 'url']) }),
    deleteLink: (linkId) => client.deleteSidebarLink({ linkId }),
  };
}

// ---- who may manage ----
/** Chatto keeps administrators' powers off until asked, for 15 minutes (FDR-046). */
export function privilege(viewer) {
  const mode = viewer?.privilegedMode;
  const until = mode?.expiresAt?.toDate?.().getTime() ?? null;
  return { available: !!mode?.available, active: !!mode?.active, until, roles: [...(mode?.roleSelection?.availableRoles ?? [])] };
}

/** Whether Administration is offered, and which of its sections work now. */
export function adminAccess(permissions, mode) {
  const may = (...flags) => flags.some((f) => !!permissions?.[f]);
  const open = {
    rooms: may('canManageRooms'),
    roles: may('canAdminManageRoles', 'canAssignRoles'),
    members: may('canAdminViewUsers'),
    moderation: may('canModerateRooms'),
    bots: may('canCreateBots', 'canManageBots'),
    invites: may('canInviteUsers', 'canManageInvites'),
    server: may('canManageServer', 'canManageNeighbors'),
    system: may('canAdminViewSystem'),                    // Chatto: owners
    events: may('canAdminViewAudit'),
    jobs: may('canManageServer'),
  };
  const sections = Object.keys(open).filter((s) => open[s]);
  return { offered: sections.length > 0 || !!mode?.available, sections, ...open,
    manageRoles: may('canAdminManageRoles'), assignRoles: may('canAssignRoles'), permit: may('canManageUserPermissions'),
    manageServer: may('canManageServer'), manageNeighbours: may('canManageServer', 'canManageNeighbors'),
    createBots: may('canCreateBots'), manageBots: may('canManageBots') };
}

const ROLE_NAMES = { owner: tr('Owner'), admin: tr('Administrator'), moderator: tr('Moderator') };
export const roleName = (name) => ROLE_NAMES[name] ?? name;

/** The question before administrator powers are turned on. */
export function privilegedPrompt(roles) {
  const which = roles.length ? tr('the permissions of {0}', roles.map(roleName).join(tr(' and '))) : tr('your administrator permissions');
  return { title: tr('Turn on administrator powers?'), message: tr('For 15 minutes, {0} work in your webmail. Then they turn off by themselves.', which) };
}

// ---- a list, as one for the page and its panel ----
/** The list `read` gives, under `key`; `run(change)` makes a change through the API and
 * reads again, also after a refusal. */
export function listStore(api, key, read) {
  let value = { [key]: null, error: false };
  const listeners = new Set();
  const set = (next) => { value = next; listeners.forEach((l) => l()); };
  let asked = 0;
  const refresh = async () => {
    const mine = (asked += 1);
    try {
      const found = await read();
      if (mine === asked) set({ [key]: found, error: false });
    } catch {
      if (mine === asked) set({ [key]: value[key], error: true });
    }
  };
  return {
    subscribe(l) { listeners.add(l); return () => listeners.delete(l); },
    get: () => value,
    refresh,
    async run(change) {
      try { return await change(api); } finally { await refresh(); }
    },
  };
}

export const layoutStore = (api) => listStore(api, 'groups', () => api.groups());

/**
 * A list read page by page, with its filter, kept while something else is shown.
 * `fetch(filter, cursor)`: { items, cursor ('' at the end), limited }.
 */
export function pageStore(fetch, first = {}) {
  let value = { filter: first, items: null, cursor: '', limited: false, error: false };
  const listeners = new Set();
  const set = (next) => { value = { ...value, ...next }; listeners.forEach((l) => l()); };
  let asked = 0;
  /** From the start, until `least` items are there or there are no more. */
  const read = async (least) => {
    const mine = (asked += 1);
    const { filter } = value;
    try {
      let page = await fetch(filter, '');
      const items = [...page.items];
      while (page.cursor && items.length < least && mine === asked) {
        page = await fetch(filter, page.cursor);
        items.push(...page.items);
      }
      if (mine === asked) set({ items, cursor: page.cursor, limited: !!page.limited, error: false });
    } catch {
      if (mine === asked) set({ error: true });
    }
  };
  return {
    subscribe(l) { listeners.add(l); return () => listeners.delete(l); },
    get: () => value,
    refresh: () => read(value.items?.length ?? 0),
    filter(filter) { set({ filter, items: null, cursor: '', error: false }); return read(0); },
    async more() {
      if (!value.cursor) return;
      const mine = (asked += 1);
      try {
        const page = await fetch(value.filter, value.cursor);
        if (mine === asked) set({ items: [...(value.items ?? []), ...page.items], cursor: page.cursor, limited: !!page.limited, error: false });
      } catch {
        if (mine === asked) set({ error: true });
      }
    },
  };
}

// ---- forms ----
export const MAX_ROOM_NAME = 30;                          // code points
export const MAX_GROUP_NAME = 80;                         // bytes
export const MAX_GROUP_DESCRIPTION = 500;                 // bytes
const bytes = (text) => new TextEncoder().encode(text).length;

export function roomProblem({ name }) {
  const length = [...name.trim()].length;
  if (!length) return tr('Give the room a name.');
  if (length > MAX_ROOM_NAME) return tr('A room’s name has at most {0} characters.', MAX_ROOM_NAME);
  return null;
}

export function groupProblem({ name, description }) {
  if (!name.trim()) return tr('Give the group a name.');
  if (bytes(name.trim()) > MAX_GROUP_NAME) return tr('The name is too long.');
  if (bytes(description.trim()) > MAX_GROUP_DESCRIPTION) return tr('The description is too long.');
  return null;
}

export function linkProblem({ label, url }) {
  if (!label.trim()) return tr('Give the link a name.');
  const to = url.trim();
  if (to.startsWith('/') && !to.startsWith('//')) return null;
  try { if (['http:', 'https:'].includes(new URL(to).protocol)) return null; } catch { /* below */ }
  return tr('An address starts with https://, http:// or /.');
}

/** What of `draft` differs from `saved`, texts without the spaces around them. */
export function changes(saved, draft) {
  const out = {};
  for (const [key, value] of Object.entries(draft)) {
    const next = typeof value === 'string' ? value.trim() : value;
    if (next !== saved[key]) out[key] = next;
  }
  return out;
}

const SLOW = [0, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 21600];

export function interval(seconds) {
  if (!seconds) return tr('Off');
  const [value, unit] = seconds % 3600 === 0 ? [seconds / 3600, 'hour'] : seconds % 60 === 0 ? [seconds / 60, 'minute'] : [seconds, 'second'];
  return `${value} ${unit}${value === 1 ? '' : 's'}`;
}

/** Chatto's choices, and the one a room has if it is another. */
export function slowOptions(current = 0) {
  return [...new Set([...SLOW, current])].sort((a, b) => a - b).map((s) => ({ value: String(s), label: interval(s) }));
}

export const THREADING = [
  { value: String(Threading.ENABLED), label: tr('Replies and threads'), description: tr('People choose.') },
  { value: String(Threading.ENCOURAGED), label: tr('Threads preferred'), description: tr('Replying starts a thread unless chosen otherwise.') },
  { value: String(Threading.REQUIRED), label: tr('Threads only'), description: tr('Every message starts a thread; replies stay in it.') },
  { value: String(Threading.DISABLED), label: tr('No threads'), description: tr('Replies stay in the room.') },
];
export const DEFAULT_THREADING = Threading.ENABLED;

// ---- order ----
/** Where to move the entry at `index` one place: { before } (undefined: to the end), or
 * null when it is at that edge already. */
export function step(list, index, by) {
  const to = index + by;
  if (index < 0 || to < 0 || to >= list.length) return null;
  return { before: by < 0 ? list[to] : list[to + 1] };
}

/** The server's own words for a refusal, after ours, as a sentence. */
export function why(text, error) {
  const said = error?.rawMessage?.trim();
  if (!said) return text;
  return `${text} ${said[0].toUpperCase()}${said.slice(1)}${/[.!?]$/.test(said) ? '' : '.'}`;
}
