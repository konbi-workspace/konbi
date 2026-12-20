// Members (SPEC 8, M5): everyone with an account, and beside the list one of them: their
// roles, their own permissions, and why they may do what they may.
import { createElement as h, useEffect, useState } from 'react';
import { Badge, Button, DetailList, DetailRow, EmptyState, Field, List, ListRow, Loading, SearchInput, Section, Select, SettingRow, Switch } from '@plugin-host/ui';
import { roleName } from '../lib/admin.js';
import { subject, verdict } from '../lib/admin-people.js';
import { getApi } from '../lib/host.js';
import { permissionLabel } from '../lib/permissions.js';
import { DM } from '../lib/rooms.js';
import { SERVICE_LOGIN } from '../lib/suggest.js';
import { adminPath } from '../lib/route.js';
import { Person, bar, barText, body, failed, note, panelTabs, problemLine, useRead } from './admin-form.js';
import { Permissions } from './admin-permissions.js';
import { useSubscription } from './hooks.js';
import { Panel } from './panel.js';
import { useWho } from './room.js';
import { Face, line, muted, plainButton } from './parts.js';
import { appLocale, tr } from '../lib/i18n.js';

const SEARCH_MS = 250;

export function MemberList({ server, services, route, narrow, show }) {
  const store = services.adminMembers;
  const who = useWho(server, services);
  const { found, error } = useSubscription(store, store.get);
  const [query, setQuery] = useState(store.query());
  useEffect(() => {
    if (query.trim() === store.query() && found) return undefined;
    const timer = setTimeout(() => void store.search(query), SEARCH_MS);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => { void store.refresh(); }, [store]);
  const top = bar(
    h(SearchInput, { key: 'search', value: query, onChange: setQuery, placeholder: tr('Search members…'), label: tr('Search members') }),
    barText(found ? `${found.total} ${found.total === 1 ? 'account' : 'accounts'}` : ''));
  const list = () => {
    if (!found) {
      return error ? h(EmptyState, { icon: 'alert-triangle', title: tr('The members couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: () => store.refresh() }, tr('Retry')) })
        : h(Loading, { label: tr('Reading members') });
    }
    if (!found.members.length) return h(EmptyState, { icon: 'users', title: found.query ? tr('Nobody by that name') : tr('No members') });
    return [
      h(List, { key: 'list', label: tr('Members') }, found.members.map((m) => {
        const person = who(m.id, m);
        return h(ListRow, {
          key: m.id, icon: h(Face, { person, size: 'sm' }), title: person.name,
          subtitle: [`@${m.login}`, m.emails[0]].filter(Boolean).join(' · '),
          selected: route.edit?.id === m.id, onClick: () => show(adminPath('member', m.id)),
          actions: [
            m.deactivated ? h(Badge, { key: 'off', tone: 'warning' }, tr('Deactivated')) : null,
            ...(narrow ? [] : m.roles.filter((r) => r !== 'everyone').map((r) => h(Badge, { key: r, tone: 'neutral' }, found.roleNames[r] || roleName(r)))),
          ].filter(Boolean),
        });
      })),
      found.more ? h('div', { key: 'more', style: { display: 'flex', justifyContent: 'center', padding: 12 } }, h(Button, { variant: 'ghost', size: 'sm', onClick: () => store.more() }, tr('Show more'))) : null,
    ];
  };
  return h('div', { style: { paddingBottom: 24 } }, top, list());
}

function Account({ services, member, access, show, reload }) {
  const [busy, setBusy] = useState(null);
  const change = (id, work, wrong) => {
    setBusy(id);
    work().catch((error) => failed(wrong, error)).finally(() => { reload(); void services.adminMembers.refresh(); setBusy(null); });
  };
  const toggle = (role, on) => change(role.name,
    () => (on ? services.members.assignRole(member.id, role.name) : services.members.revokeRole(member.id, role.name)),
    on ? tr('The role couldn’t be given.') : tr('The role couldn’t be taken away.'));
  const activation = async () => {
    const off = !member.deactivated;
    const sure = await getApi().ui.confirm(off
      ? { title: tr('Deactivate {0}?', member.displayName), message: tr('They can’t use Chat until reactivated. Messages, files and rooms are kept.'), confirmLabel: tr('Deactivate'), danger: true }
      : { title: tr('Reactivate {0}?', member.displayName), message: tr('They can sign in again.'), confirmLabel: tr('Reactivate') });
    if (sure) change('activation', () => services.members.setDeactivated(member.id, off), off ? tr('The account couldn’t be deactivated.') : tr('The account couldn’t be reactivated.'));
  };
  const may = (role) => {
    const on = member.roles.includes(role.name);
    return member.mayAssign && (!member.limits || (on ? member.limits.revoke : member.limits.assign).includes(role.name));
  };
  const roles = member.allRoles.filter((r) => r.name !== 'everyone');
  // The server's own helper: without it, people who leave keep their access.
  const own = member.login === SERVICE_LOGIN;
  return body(
    own ? h('div', { key: 'own' }, note(tr('This account belongs to the server itself, which uses it to deactivate people who leave. It can’t be changed here.'))) : null,
    h(DetailList, { key: 'details' },
      h(DetailRow, { label: tr('Username') }, `@${member.login}`),
      member.emails.length ? h(DetailRow, { label: member.emails.length > 1 ? tr('E-mail addresses') : tr('E-mail') }, member.emails.join(', ')) : null,
      member.createdAt ? h(DetailRow, { label: tr('Since') }, new Date(member.createdAt).toLocaleDateString(appLocale(), { dateStyle: 'medium' })) : null),
    h(Section, { key: 'roles', title: tr('Roles'), description: tr('A role that your directory gives may be set again by it.') },
      h('div', { 'data-testid': 'roles' }, roles.map((role) => h('div', { key: role.name, 'data-role': role.name },
        h(SettingRow, { label: role.displayName || roleName(role.name), htmlFor: `member-role-${role.name}` },
          h(Switch, { id: `member-role-${role.name}`, label: role.displayName || roleName(role.name), checked: member.roles.includes(role.name), disabled: own || busy !== null || !may(role), onChange: (on) => toggle(role, on) })))))),
    access.moderation && !own ? h(Section, { key: 'rooms', title: tr('Rooms') },
      h('div', null, h(Button, { variant: 'secondary', icon: 'user-minus', onClick: () => show(adminPath('removal', member.id)) }, tr('Remove from a room')))) : null,
    member.mayDeactivate && !own ? h(Section, { key: 'access', title: tr('Access'), description: member.deactivated ? tr('Deactivated: they can’t use Chat.') : tr('Deactivating stops their use of Chat and keeps what they wrote. Accounts come and go with the directory.') },
      h('div', null, h(Button, { variant: member.deactivated ? 'secondary' : 'destructive', icon: member.deactivated ? 'user-check' : 'user-off', busy: busy === 'activation', disabled: busy !== null, onClick: activation }, member.deactivated ? tr('Reactivate') : tr('Deactivate')))) : null);
}

const VERDICTS = { allow: { tone: 'success', text: tr('Allowed') }, deny: { tone: 'danger', text: tr('Denied') }, none: { tone: 'neutral', text: tr('No') } };

function Explanation({ row, roles, userId }) {
  const [open, setOpen] = useState(false);
  const badge = VERDICTS[row.state] ?? VERDICTS.none;
  return h('div', { 'data-permission': row.permission, 'data-state': row.state, style: { borderBottom: line, padding: '8px 0' } },
    h('button', { type: 'button', 'aria-expanded': open, onClick: () => setOpen(!open), style: { ...plainButton, display: 'flex', alignItems: 'flex-start', gap: 10, width: '100%' } },
      h('span', { style: { flex: 1, minWidth: 0 } },
        h('span', { style: { display: 'block', fontSize: 14 } }, permissionLabel(row.permission)),
        h('span', { style: { display: 'block', fontSize: 12, color: muted } }, verdict(row, roles, userId))),
      h(Badge, { tone: badge.tone }, badge.text)),
    // Every rule that was looked at; the one that counted is bold.
    open ? h('ul', { 'data-testid': 'trace', style: { margin: '6px 0 0', padding: 0, listStyle: 'none', fontSize: 12 } },
      row.trace.length ? row.trace.map((t, at) => h('li', { key: at, style: { padding: '2px 0', fontWeight: t.applied ? 600 : 400, color: t.applied ? 'inherit' : muted } },
        `${subject(t.by, roles, userId)} · ${t.level}: ${t.decision === 'allow' ? 'allows' : t.decision === 'deny' ? 'denies' : tr('not set')}`))
        : h('li', { style: { color: muted } }, tr('No rule says anything.'))) : null);
}

function Why({ services, member, rooms }) {
  const [room, setRoom] = useState('');
  const [query, setQuery] = useState('');
  const read = useRead(() => services.members.explain(member.id, room || undefined), `${member.id} ${room}`);
  const options = [{ value: '', label: tr('Across the server') }, ...rooms.filter((r) => r.type !== DM).map((r) => ({ value: r.id, label: tr('Room: #{0}', r.name) }))];
  const wanted = query.trim().toLowerCase();
  const rows = read.value?.filter((r) => !wanted || `${permissionLabel(r.permission)} ${r.permission}`.toLowerCase().includes(wanted));
  return body(
    h('div', { key: 'where', style: { display: 'flex', flexDirection: 'column', gap: 10 } },
      note(tr('What they may do, and which rule says so. Open a line for every rule looked at.')),
      h(Field, { label: tr('Where') }, h(Select, { block: true, 'aria-label': tr('Where'), value: room, options, onChange: setRoom })),
      h(SearchInput, { value: query, onChange: setQuery, placeholder: tr('Find a permission…'), label: tr('Find a permission'), className: 'w-full' })),
    read.error ? problemLine(tr('The explanation couldn’t be read.')) : !rows ? h(Loading, { label: tr('Asking the server') })
      : h('div', { key: 'rows', 'data-testid': 'explanations' }, rows.map((row) => h(Explanation, { key: `${room} ${row.permission}`, row, roles: member.allRoles, userId: member.id })),
        rows.length ? null : note(tr('Nothing by that name.'))));
}

function Member({ server, services, access, rooms, userId, narrow, close, show }) {
  const who = useWho(server, services);
  const read = useRead(() => services.members.member(userId), `${userId} ${access.members} ${access.permit} ${access.manageRoles}`);
  const [chosen, setTab] = useState(null);
  const [last, setLast] = useState(null);                  // shown while it is read again
  useEffect(() => { if (read.value !== undefined) setLast(read.value); }, [read.value]);
  const member = read.value === undefined ? last : read.value;
  const tabs = member ? [
    { id: 'account', label: tr('Account') },
    member.mayPermit ? { id: 'permissions', label: tr('Permissions') } : null,
    member.mayExplain ? { id: 'why', label: tr('Why') } : null,
  ].filter(Boolean) : [];
  const tab = tabs.some((t) => t.id === chosen) ? chosen : 'account';
  const content = read.error ? h(EmptyState, { icon: 'alert-triangle', title: tr('The account couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: read.reload }, tr('Retry')) })
    : member === undefined || (read.value === undefined && !last) ? h(Loading, { label: tr('Reading the account') })
      : !member ? h(EmptyState, { icon: 'users', title: tr('No such account') })
        : h('div', null,
          h('div', { style: { padding: '12px 14px 0' } }, h(Person, { person: who(member.id, member) }, member.deactivated ? h(Badge, { tone: 'warning' }, tr('Deactivated')) : null)),
          tab === 'permissions' ? h(Permissions, {
            subjectKey: member.id, who: 'person', locked: member.login === SERVICE_LOGIN ? tr('This account belongs to the server itself.') : undefined,
            read: () => services.permissions.getUserPermissionMatrix(member.id),
            write: (scope, permission, state) => services.permissions.setUserPermission({ userId: member.id, scope, permission, state }),
          }) : tab === 'why' ? h(Why, { services, member, rooms }) : h(Account, { services, member, access, show, reload: read.reload }));
  return h(Panel, { title: tr('Account'), narrow, onClose: close, toolbar: panelTabs(tr('Account'), tabs, tab, setTab) }, content);
}

export function MembersPanel(props) {
  const { route, access, narrow, show } = props;
  const close = () => show(adminPath('members'));
  if (!access.members) return h(Panel, { title: tr('Account'), narrow, onClose: close }, h(EmptyState, { icon: 'lock', title: tr('Administrator powers are needed') }));
  return h(Member, { ...props, key: route.edit.id, userId: route.edit.id, close });
}
