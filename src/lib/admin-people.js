// Roles, members, why someone may do something, and suspensions (SPEC 8, M5). The server
// decides every one of them.
import { createChattoClient } from '@chatto/client/api/connect';
import { mapDirectoryMember } from '@chatto/client/api/directoryMemberView';
// The library publishes no path to its generated services.
import { AdminUserService } from '../../node_modules/@chatto/client/api-types/src/chatto/admin/v1/members_connect.js';
import { AdminPermissionService } from '../../node_modules/@chatto/client/api-types/src/chatto/admin/v1/permissions_connect.js';
import { AdminRoleService } from '../../node_modules/@chatto/client/api-types/src/chatto/admin/v1/roles_connect.js';
import { listStore, roleName } from './admin.js';
import { permissionLabel } from './permissions.js';
import { tr } from './i18n.js';

function toMember(member) {
  return {
    ...mapDirectoryMember({ user: member.user, roles: member.roles, createdAt: member.createdAt }),
    emails: [...(member.verifiedEmails ?? [])],
    deactivated: !!member.deactivated,
    mayDeactivate: !!member.viewerCanChangeDeactivation,
  };
}

const KIND = { ROOM: 3 };                                  // Chatto's PermissionScopeKind
const DECISION = { 1: 'allow', 2: 'deny' };                // PermissionDecision; else none
const LEVEL = { 1: tr('the whole server'), 2: tr('the room’s group'), 3: tr('the room'), 4: tr('direct messages') };

export function createPeopleAPI(config) {
  const users = createChattoClient(AdminUserService, config);
  const roles = createChattoClient(AdminRoleService, config);
  const permissions = createChattoClient(AdminPermissionService, config);
  return {
    /** Oldest account first: { members, total, more }. */
    async list(search, offset, limit) {
      const res = await users.listMembers({ search, page: { limit, offset } });
      const ids = [...res.userIds];
      const read = ids.length ? await users.batchGetMembers({ userIds: ids }) : { members: [], roles: [] };
      const found = new Map(read.members.map((m) => [m.user?.id, toMember(m)]));
      return { members: ids.map((id) => found.get(id)).filter(Boolean), total: Number(res.page?.totalCount ?? ids.length), more: !!res.page?.hasMore,
        roleNames: Object.fromEntries(read.roles.map((r) => [r.name, r.displayName])) };
    },
    /** One person, with what may be done about their roles; or null. */
    async member(userId) {
      const res = await users.getMember({ target: { case: 'userId', value: userId } });
      if (!res.member) return null;
      return {
        ...toMember(res.member),
        mayAssign: !!res.viewerCanAssignRoles,
        mayPermit: !!res.viewerCanManageUserPermissions,
        mayExplain: !!res.viewerCanManageRoles,
        allRoles: res.roles.map((r) => ({ name: r.role?.name ?? '', displayName: r.role?.displayName ?? '' })).filter((r) => r.name),
        // Older servers don't say; then the server's refusal is the answer.
        limits: res.roleAssignmentLimitsEnforced ? { assign: [...res.assignableRoleNames], revoke: [...res.revocableRoleNames] } : null,
      };
    },
    assignRole: (userId, name) => users.assignRole({ userId, roleName: name }),
    revokeRole: (userId, name) => users.revokeRole({ userId, roleName: name }),
    setDeactivated: (userId, deactivated) => users.setUserDeactivated({ userId, deactivated }),
    /** Every custom role's name, in the new order. */
    reorderRoles: (names) => roles.reorderRoles({ roleNames: names }),
    /** Why `userId` may or may not: across the server, or in one room. */
    async explain(userId, roomId) {
      const res = await permissions.explainPermissions({ userId, ...(roomId ? { roomId, scope: { kind: KIND.ROOM, id: roomId } } : {}) });
      return res.explanations.map((e) => ({
        permission: e.permission, state: DECISION[e.state] ?? 'none', level: LEVEL[e.decidedAt] ?? null, by: e.decidedByRole, through: e.includedByPermission,
        trace: e.trace.map((t) => ({ level: LEVEL[t.level] ?? '', by: t.roleName, decision: DECISION[t.decision] ?? 'none', applied: t.applied })),
      }));
    },
  };
}

// ---- roles ----
// Chatto's own reasons, which aren't roles.
const REASONS = { '@privileged-mode': tr('Administrator powers are off'), '@dm-policy': tr('Direct messages don’t allow it'), '@bot-allowlist': tr('The bot hasn’t been given it'), '@bot-owner-ceiling': tr('The bot’s owner may not') };

/** Whose a decision is, in words: a role, or the person asked about (`userId`). */
export function subject(name, roles = [], userId = '') {
  if (!name || name === userId) return tr('Set for this person');
  if (Object.hasOwn(REASONS, name)) return REASONS[name];
  if (name === 'everyone') return tr('Everyone');
  return roles.find((r) => r.name === name)?.displayName || roleName(name);
}

/** An explanation in one line. */
export function verdict(row, roles, userId) {
  if (row.state === 'none') return tr('Not given by any role');
  const from = Object.hasOwn(REASONS, row.by) ? REASONS[row.by] : tr('{0}, for {1}', subject(row.by, roles, userId), row.level ?? tr('the whole server'));
  return row.through ? tr('{0}, as part of “{1}”', from, permissionLabel(row.through)) : from;
}

export const MAX_ROLE_NAME = 80;                          // of what is shown, in bytes
const bytes = (text) => new TextEncoder().encode(text).length;

/** `isNew`: the name (the @handle) is chosen once. */
export function roleProblem({ name, displayName, description }, isNew) {
  if (isNew && !/^[a-z](?:[a-z0-9-]{0,30}[a-z0-9])?$/.test(name.trim())) return tr('A handle is at most 32 small letters, digits or hyphens, from a letter to a letter or digit.');
  if (!displayName.trim()) return tr('Give the role a name.');
  if (bytes(displayName.trim()) > MAX_ROLE_NAME) return tr('The name is too long.');
  if (bytes(description.trim()) > 500) return tr('The description is too long.');
  return null;
}

/** Chatto's order on screen: the higher position first (owner), everyone last. */
export const sortRoles = (roles) => [...roles].sort((a, b) => b.position - a.position);

/**
 * The custom roles' names as `reorderRoles` takes them (lowest first), after moving
 * `name` one place on screen (`by` -1: up); null at an edge.
 */
export function reorder(roles, name, by) {
  const names = sortRoles(roles).filter((r) => !r.isSystem).map((r) => r.name);
  const at = names.indexOf(name);
  const to = at + by;
  if (at < 0 || to < 0 || to >= names.length) return null;
  [names[at], names[to]] = [names[to], names[at]];
  return names.reverse();
}

// ---- suspensions ----
export const SUSPENSIONS = [
  { value: 'none', label: tr('No: they may join again') },
  { value: '1', label: tr('For a day') },
  { value: '7', label: tr('For a week') },
  { value: '30', label: tr('For 30 days') },
  { value: 'indefinite', label: tr('Until lifted') },
];

/** The library's suspension for a choice, from `now`. */
export function suspension(choice, now = Date.now()) {
  if (choice === 'none' || choice === 'indefinite') return { kind: choice };
  return { kind: 'until', expiresAt: new Date(now + Number(choice) * 86400000).toISOString() };
}

export const MAX_REASON = 1000;

export function removalProblem({ person, room, reason }) {
  if (!person) return tr('Choose a person.');
  if (!room) return tr('Choose a room.');
  if (!reason.trim()) return tr('Say why.');
  if ([...reason.trim()].length > MAX_REASON) return tr('The reason is too long.');
  return null;
}

// ---- the member list ----
export const MEMBER_PAGE = 50;

/**
 * The member list, kept while a panel or another section is shown: `search(text)`,
 * `more()` and `refresh()`, which reads again as many as are shown.
 */
export function memberStore(api) {
  let query = '';
  let shown = MEMBER_PAGE;
  const list = listStore(api, 'found', async () => {
    const out = { query, members: [], total: 0, more: false, roleNames: {} };
    while (out.members.length < shown) {
      const page = await api.list(query, out.members.length, Math.min(shown - out.members.length, MEMBER_PAGE));
      Object.assign(out, { members: [...out.members, ...page.members], total: page.total, more: page.more, roleNames: { ...out.roleNames, ...page.roleNames } });
      if (!page.more || !page.members.length) break;
    }
    return out;
  });
  return {
    ...list,
    query: () => query,
    search(text) { query = text.trim(); shown = MEMBER_PAGE; return list.refresh(); },
    more() { shown += MEMBER_PAGE; return list.refresh(); },
  };
}
