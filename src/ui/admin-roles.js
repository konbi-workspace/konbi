// Roles (SPEC 8, M5): the list in Chatto's order, and beside it one role: what it is
// called, who holds it, and what it may do.
import { createElement as h, useEffect, useState } from 'react';
import { Badge, Button, DetailList, DetailRow, EmptyState, Field, Icon, Input, List, ListRow, Loading, RowAction, Section, SettingRow, Switch, Textarea } from '@plugin-host/ui';
import { changes } from '../lib/admin.js';
import { reorder, roleProblem, sortRoles } from '../lib/admin-people.js';
import { getApi } from '../lib/host.js';
import { adminPath } from '../lib/route.js';
import { Finder, Person, bar, barText, body, failed, fields, note, panelTabs, problemLine, useDraft, useRead } from './admin-form.js';
import { Permissions } from './admin-permissions.js';
import { useSubscription } from './hooks.js';
import { Panel } from './panel.js';
import { Menu as Popup } from './popover.js';
import { useWho } from './room.js';

const MOST_MEMBERS = 50;
const counted = (n) => `${n} ${n === 1 ? 'member' : 'members'}`;

export function RoleList({ services, access, route, narrow, show }) {
  const store = services.adminRoles;
  const { catalog, error } = useSubscription(store, store.get);
  const [menu, setMenu] = useState(null);
  useEffect(() => { void store.refresh(); }, [store, access.manageRoles]);
  if (!catalog) {
    return error ? h(EmptyState, { icon: 'alert-triangle', title: 'The roles couldn’t be read', actions: h(Button, { icon: 'refresh', onClick: () => store.refresh() }, 'Retry') })
      : h(Loading, { label: 'Reading the roles' });
  }
  const roles = sortRoles(catalog.roles);
  const move = (names) => store.run(() => services.members.reorderRoles(names)).catch((err) => failed('The role couldn’t be moved.', err));
  const moves = (role) => {
    const up = reorder(roles, role.name, -1);
    const down = reorder(roles, role.name, 1);
    return [
      up ? { icon: 'arrow-up', label: 'Move up', onClick: () => move(up) } : null,
      down ? { icon: 'arrow-down', label: 'Move down', onClick: () => move(down) } : null,
    ].filter(Boolean);
  };
  return h('div', { style: { paddingBottom: 24 } },
    bar(barText('Roles give permissions to those who hold them.'),
      access.manageRoles ? h(Button, { key: 'new', size: 'sm', variant: 'secondary', icon: 'plus', onClick: () => show(adminPath('new-role')) }, 'New role') : null),
    h(List, { label: 'Roles' }, roles.map((role) => h(ListRow, {
      key: role.name, icon: h(Icon, { name: role.name === 'everyone' ? 'users' : role.isSystem ? 'shield' : 'tag' }),
      title: role.displayName, subtitle: [`@${role.name}`, role.description].filter(Boolean).join(' · '),
      selected: route.edit?.id === role.name, onClick: () => show(adminPath('role', role.name)),
      actions: [
        narrow || role.memberCount === undefined ? null : h(Badge, { key: 'members', tone: 'neutral' }, counted(role.memberCount)),
        access.manageRoles && !role.isSystem && moves(role).length
          ? h(RowAction, { key: 'more', icon: 'dots', label: `Actions for ${role.displayName}`, onClick: (e) => setMenu({ anchor: e.currentTarget, label: role.displayName, items: moves(role) }) }) : null,
      ].filter(Boolean),
    }))),
    menu ? h(Popup, { ...menu, onClose: () => setMenu(null) }) : null);
}

const flags = (draft, set, { pingable, powers }) => h('div', null,
  pingable ? h(SettingRow, { label: 'May be mentioned', htmlFor: 'role-pingable', description: 'An @mention of the role notifies its members in the room.' },
    h(Switch, { id: 'role-pingable', label: 'May be mentioned', checked: draft.pingable, onChange: set('pingable') })) : null,
  powers ? h(SettingRow, { label: 'Only with administrator powers', htmlFor: 'role-powers', description: 'Its permissions work while a member has turned the powers on.' },
    h(Switch, { id: 'role-powers', label: 'Only with administrator powers', checked: draft.requiresShieldMode, onChange: set('requiresShieldMode') })) : null);

/** Chatto keeps its own roles' names; only some of their switches may change. */
function RoleForm({ services, role, manage, show, reload }) {
  const saved = { displayName: role.displayName, description: role.description, pingable: role.pingable, requiresShieldMode: !!role.requiresShieldMode };
  const { draft, set, busy, run } = useDraft(saved);
  const change = changes(saved, draft);
  const changed = Object.keys(change).length > 0;
  const shown = { pingable: role.name !== 'everyone', powers: role.name !== 'everyone' && role.name !== 'owner' };
  const problem = role.isSystem ? null : roleProblem({ name: role.name, ...draft }, false);
  const save = (e) => {
    e.preventDefault();
    if (!changed || problem || busy) return;
    run(async () => {
      await services.adminRoles.run((api) => api.updateRole({ name: role.name, ...change }));
      getApi().toast.success('Role saved.');
      reload();
    }, 'The role couldn’t be saved.');
  };
  const remove = async () => {
    const sure = await getApi().ui.confirm({ title: `Delete the role “${role.displayName}”?`, message: 'Its members lose what it gave them. This can’t be undone.', confirmLabel: 'Delete', danger: true });
    if (sure) run(async () => { await services.adminRoles.run((api) => api.deleteRole(role.name)); show(adminPath('roles')); }, 'The role couldn’t be deleted.');
  };
  const details = h(DetailList, { key: 'details' },
    h(DetailRow, { label: 'Handle' }, `@${role.name}`),
    role.isSystem || !manage ? h(DetailRow, { label: 'Name' }, role.displayName) : null,
    (role.isSystem || !manage) && role.description ? h(DetailRow, { label: 'Description' }, role.description) : null);
  if (!manage) return body(details);
  return body(
    details,
    h('form', { key: 'form', onSubmit: save, style: fields },
      role.isSystem ? note('A role that comes with Chat keeps its name.') : h(Field, { label: 'Name' }, h(Input, { value: draft.displayName, onChange: set('displayName'), 'aria-label': 'Name', autoComplete: 'off' })),
      role.isSystem ? null : h(Field, { label: 'Description' }, h(Textarea, { value: draft.description, onChange: set('description'), rows: 3, 'aria-label': 'Description' })),
      flags(draft, set, shown),
      problemLine(problem),
      shown.pingable || shown.powers || !role.isSystem ? h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !changed || !!problem }, 'Save')) : null),
    role.isSystem ? null : h(Section, { key: 'delete', title: 'Delete', description: 'Takes the role from everyone who holds it.' },
      h('div', null, h(Button, { variant: 'destructive', icon: 'trash', disabled: busy, onClick: remove }, 'Delete role'))));
}

function RoleMembers({ server, services, role }) {
  const who = useWho(server, services);
  const members = useRead(() => services.roles.listMembers(role.name, { limit: MOST_MEMBERS, offset: 0 }), role.name);
  const [busy, setBusy] = useState(null);
  const change = (id, work, wrong) => {
    setBusy(id);
    return services.adminRoles.run(work).then(() => { members.reload(); }).catch((error) => { failed(wrong, error); return false; }).finally(() => setBusy(null));
  };
  const add = (m) => change(m.id, () => services.members.assignRole(m.id, role.name), `${m.displayName} couldn’t be given the role.`);
  const take = async (m) => {
    const sure = await getApi().ui.confirm({ title: `Take “${role.displayName}” from ${m.displayName}?`, message: 'They lose what it gave them.', confirmLabel: 'Take away', danger: true });
    if (sure) await change(m.id, () => services.members.revokeRole(m.id, role.name), 'The role couldn’t be taken away.');
  };
  const list = members.value?.users;
  const total = members.value?.totalCount;
  return body(h(Section, { key: 'members', title: total === undefined ? 'Members' : `Members (${total})` },
    h(Finder, { server, services, label: 'Add someone', button: 'Add', except: new Set((list ?? []).map((m) => m.id)), busy, onPick: add }),
    members.error ? problemLine('The members couldn’t be read.') : !list ? h(Loading, { label: 'Reading members' })
      : h('div', { 'data-testid': 'members' }, list.map((m) => h(Person, { key: m.id, person: who(m.id, m) },
        h(RowAction, { icon: 'user-minus', label: `Remove ${m.displayName}`, danger: true, onClick: () => take(m) }))),
      list.length ? null : note('Nobody holds it.')),
    list && total > list.length ? note(`The first ${list.length} are shown.`) : null));
}

function NewRole({ services, show }) {
  const { draft, set, busy, run } = useDraft({ name: '', displayName: '', description: '', pingable: false, requiresShieldMode: false });
  const problem = roleProblem(draft, true);
  const create = (e) => {
    e.preventDefault();
    if (problem || busy) return;
    const name = draft.name.trim();
    run(async () => {
      await services.adminRoles.run((api) => api.createRole({ ...draft, name, displayName: draft.displayName.trim(), description: draft.description.trim() }));
      show(adminPath('role', name));
    }, 'The role couldn’t be created.');
  };
  return body(h('form', { key: 'form', onSubmit: create, style: fields },
    h(Field, { label: 'Name' }, h(Input, { value: draft.displayName, onChange: set('displayName'), 'aria-label': 'Name', autoComplete: 'off', autoFocus: true })),
    h(Field, { label: 'Handle', hint: 'How it is mentioned, as in @site-managers. It can’t be changed later.' }, h(Input, { value: draft.name, onChange: set('name'), 'aria-label': 'Handle', autoComplete: 'off', autoCapitalize: 'none' })),
    h(Field, { label: 'Description' }, h(Textarea, { value: draft.description, onChange: set('description'), rows: 3, 'aria-label': 'Description' })),
    flags(draft, set, { pingable: true, powers: true }),
    draft.name.trim() && draft.displayName.trim() ? problemLine(problem) : null,
    h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !!problem }, 'Create role'))));
}

function Role({ server, services, access, name, narrow, close, show }) {
  const read = useRead(() => services.roles.getRole(name), `${name} ${access.manageRoles} ${access.assignRoles}`);
  const [chosen, setTab] = useState(null);
  const [version, setVersion] = useState(0);
  const role = read.value?.role;
  const manage = !!read.value?.viewerCanManageRoles;
  const tabs = role ? [
    { id: 'role', label: 'Role' },
    read.value.viewerCanAssignRoles && role.name !== 'everyone' ? { id: 'members', label: 'Members' } : null,
    manage ? { id: 'permissions', label: 'Permissions' } : null,
  ].filter(Boolean) : [];
  const tab = tabs.some((t) => t.id === chosen) ? chosen : 'role';
  const reload = () => { read.reload(); setVersion((n) => n + 1); };
  const content = read.error ? h(EmptyState, { icon: 'alert-triangle', title: 'The role couldn’t be read', actions: h(Button, { icon: 'refresh', onClick: read.reload }, 'Retry') })
    : read.value === undefined ? h(Loading, { label: 'Reading the role' })
      : !role ? h(EmptyState, { icon: 'shield', title: 'No such role' })
        : tab === 'members' ? h(RoleMembers, { server, services, role })
          : tab === 'permissions' ? h(Permissions, {
            subjectKey: role.name, who: 'role',
            read: () => services.permissions.getRolePermissionMatrix(role.name),
            write: (scope, permission, state) => services.permissions.setRolePermission({ roleName: role.name, scope, permission, state }),
            locked: role.name === 'owner' ? 'Owners may do everything while their powers are on.' : undefined,
          })
            // A new form after each save, filled with what the server keeps.
            : h(RoleForm, { key: `${version} ${role.displayName} ${role.description} ${role.pingable} ${role.requiresShieldMode}`, services, role, manage, show, reload });
  return h(Panel, { title: role?.displayName ?? 'Role', narrow, onClose: close, toolbar: panelTabs('Role', tabs, tab, setTab) }, content);
}

export function RolesPanel({ server, services, route, access, narrow, show }) {
  const close = () => show(adminPath('roles'));
  const { what, id } = route.edit;
  if (what === 'new-role') {
    return h(Panel, { title: 'New role', narrow, onClose: close },
      access.manageRoles ? h(NewRole, { services, show }) : h(EmptyState, { icon: 'lock', title: 'Administrator powers are needed' }));
  }
  if (!access.roles) return h(Panel, { title: 'Role', narrow, onClose: close }, h(EmptyState, { icon: 'lock', title: 'Administrator powers are needed' }));
  return h(Role, { key: id, server, services, access, name: id, narrow, close, show });
}
