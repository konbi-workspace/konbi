// A permission matrix as the editor lists it (SPEC 8, M5): one place at a time, with the
// permissions' names. Chatto says which apply where, and decides each of them.
import { getPermissionCategory } from '@chatto/client/util/permissionCatalog';

const CATEGORIES = { server: 'Server', room: 'Rooms', message: 'Messages', call: 'Calls', user: 'People', role: 'Roles', admin: 'Administration', bot: 'Bots', other: 'Other' };

const LABELS = {
  'server.manage': 'Change the server’s settings',
  'server.manage-neighbors': 'Change the list of neighbour servers',
  'room.create': 'Create rooms',
  'room.join': 'Join rooms',
  'room.invite': 'Invite people to rooms',
  'room.list': 'See rooms in the list',
  'room.manage': 'Manage rooms and their members',
  'room.manage-notice': 'Write room notices',
  'room.remove-member': 'Remove and suspend members',
  'message.read': 'Read messages',
  'message.read-interactions': 'Read own and mentioning threads',
  'message.post': 'Post messages',
  'message.post-in-thread': 'Reply in threads',
  'message.post-in-interactions': 'Reply in own and mentioning threads',
  'message.attach': 'Attach files',
  'message.echo': 'Show thread replies in the room',
  'message.pin': 'Pin messages',
  'message.manage': 'Edit and delete others’ messages',
  'message.react': 'React to messages',
  'call.start': 'Start calls',
  'call.join': 'Join calls',
  'call.voice': 'Speak in calls',
  'call.camera': 'Use the camera in calls',
  'call.screenshare': 'Share the screen in calls',
  'role.manage': 'Manage roles and their permissions',
  'role.assign': 'Give and take roles',
  'admin.view-users': 'See the member list',
  'admin.view-audit': 'See the event log',
  'user.invite': 'Create own invite codes',
  'user.manage-invites': 'Manage everyone’s invite codes',
  'user.manage-accounts': 'Manage accounts',
  'user.manage-permissions': 'Set one person’s permissions',
  'user.delete-self': 'Delete own account',
  'user.delete-any': 'Delete any account',
  'bot.create': 'Create bots',
  'bot.manage': 'Manage all bots',
};
export const permissionLabel = (id) => LABELS[id] ?? id;

/** A matrix scope's id without Chatto's "group:" or "room:" before it. */
const plain = (id) => String(id).replace(/^(group|room):/, '');

/** A matrix scope as the calls that change it take it. */
export function target(scope) {
  if (scope.kind === 'GROUP') return { tier: 'group', groupId: plain(scope.id) };
  if (scope.kind === 'ROOM') return { tier: 'room', roomId: plain(scope.id) };
  return { tier: scope.kind === 'DM' ? 'dm' : 'server' };
}

/** The places of a matrix, as choices. */
export function places(matrix) {
  return matrix.scopes.map((s) => ({ value: s.id, label: s.kind === 'SERVER' ? 'The whole server' : s.kind === 'DM' ? 'Direct messages' : s.kind === 'GROUP' ? `Group: ${s.label}` : `Room: #${s.label}` }));
}

/**
 * The permissions that apply at one place, by category:
 * [{ id, title, rows: [{ permission, label, override, effective, mayAllow }] }].
 * `query` filters by name or identifier.
 */
export function permissionGroups(matrix, scopeId, query = '') {
  const cells = new Map(matrix.cells.filter((c) => c.scopeId === scopeId).map((c) => [c.permission, c]));
  const wanted = query.trim().toLowerCase();
  const groups = new Map();
  for (const permission of matrix.applicablePermissions) {
    const cell = cells.get(permission);                   // Chatto lists those that apply here
    const label = permissionLabel(permission);
    if (!cell || (wanted && !`${label} ${permission}`.toLowerCase().includes(wanted))) continue;
    const category = getPermissionCategory(permission);
    if (!groups.has(category)) groups.set(category, { id: category, title: CATEGORIES[category] ?? CATEGORIES.other, rows: [] });
    groups.get(category).rows.push({ permission, label, override: cell.override, effective: cell.effective, mayAllow: cell.allowPermitted !== false });
  }
  const order = Object.keys(CATEGORIES);
  return [...groups.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

const STATES = { ALLOW: 'allow', DENY: 'deny', NONE: 'neutral' };
export const stateOf = (decision) => STATES[decision] ?? 'neutral';

/** The choices for a row. "Allow" is left out when one may not grant it. */
export function choices(row) {
  return [
    { value: 'neutral', label: 'Not set' },
    row.mayAllow || row.override === 'ALLOW' ? { value: 'allow', label: 'Allow' } : null,
    { value: 'deny', label: 'Deny' },
  ].filter(Boolean);
}

/**
 * What an unset row comes to. A role's answer comes from wider places; a person's also
 * from their roles. `who`: 'role' or 'person'.
 */
export function inherited(row, who) {
  if (row.override !== 'NONE') return null;
  if (row.effective === 'ALLOW') return who === 'role' ? 'Allowed from a wider place' : 'Allowed, by a role or a wider place';
  if (row.effective === 'DENY') return who === 'role' ? 'Denied from a wider place' : 'Denied, by a role or a wider place';
  return null;
}
