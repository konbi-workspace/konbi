// A permission matrix as the editor lists it (SPEC 8, M5): one place at a time, with the
// permissions' names. Chatto says which apply where, and decides each of them.
import { getPermissionCategory } from '@chatto/client/util/permissionCatalog';
import { tr } from './i18n.js';

const CATEGORIES = { server: tr('Server'), room: tr('Rooms'), message: tr('Messages'), call: 'Calls', user: tr('People'), role: 'Roles', admin: tr('Administration'), bot: tr('Bots'), other: tr('Other') };

const LABELS = {
  'server.manage': tr('Change the server’s settings'),
  'server.manage-neighbors': tr('Change the list of neighbour servers'),
  'room.create': tr('Create rooms'),
  'room.join': tr('Join rooms'),
  'room.invite': tr('Invite people to rooms'),
  'room.list': tr('See rooms in the list'),
  'room.manage': tr('Manage rooms and their members'),
  'room.manage-notice': tr('Write room notices'),
  'room.remove-member': tr('Remove and suspend members'),
  'message.read': tr('Read messages'),
  'message.read-interactions': tr('Read own and mentioning threads'),
  'message.post': tr('Post messages'),
  'message.post-in-thread': tr('Reply in threads'),
  'message.post-in-interactions': tr('Reply in own and mentioning threads'),
  'message.attach': tr('Attach files'),
  'message.echo': tr('Show thread replies in the room'),
  'message.pin': tr('Pin messages'),
  'message.manage': tr('Edit and delete others’ messages'),
  'message.react': tr('React to messages'),
  'call.start': tr('Start calls'),
  'call.join': tr('Join calls'),
  'call.voice': tr('Speak in calls'),
  'call.camera': tr('Use the camera in calls'),
  'call.screenshare': tr('Share the screen in calls'),
  'role.manage': tr('Manage roles and their permissions'),
  'role.assign': tr('Give and take roles'),
  'admin.view-users': tr('See the member list'),
  'admin.view-audit': tr('See the event log'),
  'user.invite': tr('Create own invite codes'),
  'user.manage-invites': tr('Manage everyone’s invite codes'),
  'user.manage-accounts': tr('Manage accounts'),
  'user.manage-permissions': tr('Set one person’s permissions'),
  'user.delete-self': tr('Delete own account'),
  'user.delete-any': tr('Delete any account'),
  'bot.create': tr('Create bots'),
  'bot.manage': tr('Manage all bots'),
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
  return matrix.scopes.map((s) => ({ value: s.id, label: s.kind === 'SERVER' ? tr('The whole server') : s.kind === 'DM' ? tr('Direct messages') : s.kind === 'GROUP' ? tr('Group: {0}', s.label) : tr('Room: #{0}', s.label) }));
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
    { value: 'neutral', label: tr('Not set') },
    row.mayAllow || row.override === 'ALLOW' ? { value: 'allow', label: tr('Allow') } : null,
    { value: 'deny', label: tr('Deny') },
  ].filter(Boolean);
}

/**
 * What an unset row comes to. A role's answer comes from wider places; a person's also
 * from their roles. `who`: 'role' or 'person'.
 */
export function inherited(row, who) {
  if (row.override !== 'NONE') return null;
  if (row.effective === 'ALLOW') return who === 'role' ? tr('Allowed from a wider place') : tr('Allowed, by a role or a wider place');
  if (row.effective === 'DENY') return who === 'role' ? tr('Denied from a wider place') : tr('Denied, by a role or a wider place');
  return null;
}
