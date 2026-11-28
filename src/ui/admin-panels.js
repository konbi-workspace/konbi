// What is edited beside the administration's list: a room with its members, a group, a
// sidebar link.
import { createElement as h, useEffect, useState } from 'react';
import { Button, EmptyState, Field, Input, Loading, RowAction, SearchInput, Section, Select, SettingRow, Switch, Textarea } from '@plugin-host/ui';
import { DEFAULT_THREADING, THREADING, changes, groupProblem, linkProblem, roomProblem, slowOptions } from '../lib/admin.js';
import { getApi } from '../lib/host.js';
import { adminPath } from '../lib/route.js';
import { isPerson } from '../lib/suggest.js';
import { failed } from './admin.js';
import { useSubscription } from './hooks.js';
import { Panel } from './panel.js';
import { useWho } from './room.js';
import { Face, line, muted } from './parts.js';

const SEARCH_MS = 250;
const MOST_MEMBERS = 50;
const MOST_FOUND = 8;

const body = (...children) => h('div', { style: { padding: '16px 14px 28px', display: 'flex', flexDirection: 'column', gap: 22 } }, children);
const note = (text) => h('p', { style: { margin: 0, fontSize: 12, color: muted } }, text);
const problemLine = (text) => (text ? h('p', { role: 'alert', style: { margin: 0, fontSize: 13, color: 'var(--color-destructive)' } }, text) : null);

/** `item.read()` once, and again after each `reload()`: undefined, null (gone) or the value. */
function useRead(read, key) {
  const [state, setState] = useState({ key: null });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    read().then((value) => { if (live) setState({ key, value }); }).catch((error) => { if (live) setState({ key, error }); });
    return () => { live = false; };
  }, [key, again]);
  return { ...(state.key === key ? state : {}), reload: () => setAgain((n) => n + 1) };
}

/** A form's fields, and one save at a time. */
function useDraft(saved) {
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const set = (field) => (value) => setDraft((d) => ({ ...d, [field]: value?.target ? value.target.value : value }));
  const run = (work, wrong) => {
    setBusy(true);
    return work().catch((error) => failed(wrong, error)).finally(() => setBusy(false));
  };
  return { draft, set, busy, run };
}

const groupField = (groups, draft, set) => h(Field, { label: 'Group' },
  h(Select, { block: true, 'aria-label': 'Group', value: draft.group, options: groups.map((g) => ({ value: g.id, label: g.name })), onChange: set('group') }));

// ---- a room ----
const roomFields = (room, groupId) => ({
  name: room.name, description: room.description, universal: room.universal, threading: String(room.threading),
  slow: String(room.slow), threadSlow: room.threadSlow === undefined ? undefined : String(room.threadSlow), events: room.events, group: groupId,
});

/** The library's names for what changed. */
function roomUpdate(change) {
  const names = { name: 'name', description: 'description', universal: 'universal', threading: 'threadingMode', slow: 'slowModeSeconds', threadSlow: 'threadSlowModeSeconds', events: 'showMembershipEvents' };
  return Object.fromEntries(Object.entries(change).filter(([k]) => names[k])
    .map(([k, v]) => [names[k], ['threading', 'slow', 'threadSlow'].includes(k) ? Number(v) : v]));
}

const threadingRow = (draft, set) => h(SettingRow, { label: 'Threads', htmlFor: 'room-threads', description: THREADING.find((t) => t.value === draft.threading)?.description },
  h(Select, { id: 'room-threads', value: draft.threading, options: THREADING, onChange: set('threading') }));

const universalRow = (draft, set) => h(SettingRow, { label: 'Everyone is in it', htmlFor: 'room-universal', description: 'Whoever may join is a member, and can’t leave.' },
  h(Switch, { id: 'room-universal', label: 'Everyone is in it', checked: draft.universal, onChange: set('universal') }));

function NewRoom({ services, groups, groupId, show }) {
  const { draft, set, busy, run } = useDraft({ name: '', description: '', group: groupId || groups[0]?.id || '', universal: false, threading: String(DEFAULT_THREADING) });
  const problem = roomProblem(draft);
  const create = (e) => {
    e.preventDefault();
    if (problem || busy || !draft.group) return;
    run(async () => {
      const room = await services.rooms.createRoom({ name: draft.name.trim(), description: draft.description.trim(), groupId: draft.group, universal: draft.universal, threadingMode: Number(draft.threading) });
      await services.adminRooms.refresh();
      show(adminPath('room', room.id));
    }, 'The room couldn’t be created.');
  };
  return body(h('form', { key: 'form', onSubmit: create, style: { display: 'flex', flexDirection: 'column', gap: 14 } },
    h(Field, { label: 'Name', hint: 'At most 30 characters, different from every other room’s.' }, h(Input, { value: draft.name, onChange: set('name'), 'aria-label': 'Name', autoComplete: 'off', autoFocus: true })),
    h(Field, { label: 'Description' }, h(Textarea, { value: draft.description, onChange: set('description'), rows: 3, 'aria-label': 'Description' })),
    groupField(groups, draft, set),
    h('div', null, universalRow(draft, set), threadingRow(draft, set)),
    draft.name.trim() ? problemLine(problem) : null,
    h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !!problem || !draft.group }, 'Create room'))));
}

function Person({ person, children }) {
  return h('div', { 'data-member': person.login, style: { display: 'flex', alignItems: 'center', gap: 10, padding: '5px 0' } },
    h(Face, { person, size: 'sm' }),
    h('span', { style: { flex: 1, minWidth: 0 } },
      h('span', { style: { display: 'block', fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, person.name),
      h('span', { style: { display: 'block', fontSize: 12, color: muted } }, `@${person.login}`)),
    children);
}

function Members({ server, services, room }) {
  const who = useWho(server, services);
  const members = useRead(() => services.directory.listRoomMembers(room.id, '', MOST_MEMBERS, 0), `${room.id} ${room.universal}`);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(null);
  useEffect(() => {
    if (!query.trim()) { setFound(null); return undefined; }
    let live = true;
    const timer = setTimeout(() => services.directory.listUsers(query.trim(), 30)
      .then((r) => { if (live) setFound(r.members.filter(isPerson)); }).catch(() => { if (live) setFound(false); }), SEARCH_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [query]);

  const change = (id, work, wrong) => {
    setBusy(id);
    work().then(() => { members.reload(); }).catch((error) => failed(wrong, error)).finally(() => setBusy(null));
  };
  const add = (m) => change(m.id, async () => { await services.rooms.addMember({ roomId: room.id, userId: m.id }); setQuery(''); }, `${m.displayName} couldn’t be added.`);
  const remove = async (m) => {
    const sure = await getApi().ui.confirm({ title: `Remove ${m.displayName} from #${room.name}?`, message: 'They can join again if the room lets them.', confirmLabel: 'Remove', danger: true });
    if (sure) change(m.id, () => services.rooms.removeMember({ roomId: room.id, userId: m.id }), `${m.displayName} couldn’t be removed.`);
  };

  const list = members.value?.members;
  const inside = new Set((list ?? []).map((m) => m.id));
  const others = (found || []).filter((m) => !inside.has(m.id)).slice(0, MOST_FOUND);
  const total = members.value?.totalCount ?? list?.length;
  return h(Section, { title: total === undefined ? 'Members' : `Members (${total})` },
    room.universal ? note('Everyone who may join is a member.') : h('div', null,
      h(SearchInput, { value: query, onChange: setQuery, placeholder: 'Add someone…', label: 'Add someone', className: 'w-full' }),
      found === false ? problemLine('People couldn’t be searched.') : null,
      query.trim() && found ? h('div', { 'data-testid': 'found', style: { borderBottom: line, padding: '4px 0' } },
        others.length ? others.map((m) => h(Person, { key: m.id, person: who(m.id, m) },
          h(Button, { size: 'sm', variant: 'secondary', busy: busy === m.id, disabled: !!busy, onClick: () => add(m) }, 'Add'))) : note('Nobody else by that name.')) : null),
    members.error ? problemLine('The members couldn’t be read.') : !list ? h(Loading, { label: 'Reading members' })
      : h('div', { 'data-testid': 'members' }, list.map((m) => h(Person, { key: m.id, person: who(m.id, m) },
        room.universal ? null : h(RowAction, { icon: 'user-minus', label: `Remove ${m.displayName}`, danger: true, onClick: () => remove(m) }))),
      list.length ? null : note('Nobody has been added.')),
    list && total > list.length ? note(`The first ${list.length} are shown.`) : null);
}

function RoomForm({ server, services, room, groups, groupId, reload }) {
  const saved = roomFields(room, groupId);
  const { draft, set, busy, run } = useDraft(saved);
  const change = changes({ ...saved, name: room.name, description: room.description }, draft);
  const changed = Object.keys(change).length > 0;
  const problem = roomProblem(draft);
  const save = (e) => {
    e.preventDefault();
    if (!changed || problem || busy) return;
    run(async () => {
      const update = roomUpdate(change);
      if (Object.keys(update).length) await services.rooms.updateRoom({ roomId: room.id, ...update });
      if (change.group) await services.adminRooms.run((api) => api.moveItem({ kind: 'room', id: room.id }, change.group));
      else await services.adminRooms.refresh();
      getApi().toast.success('Room saved.');
      reload();
    }, 'The room couldn’t be saved.');
  };
  const archive = async () => {
    if (!room.archived) {
      const sure = await getApi().ui.confirm({ title: `Archive #${room.name}?`, message: 'It leaves everyone’s menu and search, and nothing more can be written. Members and messages are kept.', confirmLabel: 'Archive', danger: true });
      if (!sure) return;
    }
    run(async () => {
      await (room.archived ? services.rooms.unarchiveRoom(room.id) : services.rooms.archiveRoom(room.id));
      await services.adminRooms.refresh();
      reload();
    }, room.archived ? 'The room couldn’t be restored.' : 'The room couldn’t be archived.');
  };
  return body(
    h('form', { key: 'form', onSubmit: save, style: { display: 'flex', flexDirection: 'column', gap: 14 } },
      h(Field, { label: 'Name' }, h(Input, { value: draft.name, onChange: set('name'), 'aria-label': 'Name', autoComplete: 'off' })),
      h(Field, { label: 'Description' }, h(Textarea, { value: draft.description, onChange: set('description'), rows: 3, 'aria-label': 'Description' })),
      groups.length && groupId ? groupField(groups, draft, set) : null,
      h('div', null,
        universalRow(draft, set),
        threadingRow(draft, set),
        h(SettingRow, { label: 'Slow mode', htmlFor: 'room-slow', description: 'The wait between one person’s messages.' },
          h(Select, { id: 'room-slow', value: draft.slow, options: slowOptions(room.slow), onChange: set('slow') })),
        draft.threadSlow === undefined ? null : h(SettingRow, { label: 'Slow mode in threads', htmlFor: 'room-thread-slow' },
          h(Select, { id: 'room-thread-slow', value: draft.threadSlow, options: slowOptions(room.threadSlow), onChange: set('threadSlow') })),
        draft.events === undefined ? null : h(SettingRow, { label: 'Show who joins and leaves', htmlFor: 'room-events' },
          h(Switch, { id: 'room-events', label: 'Show who joins and leaves', checked: draft.events, onChange: set('events') }))),
      problemLine(problem),
      h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !changed || !!problem }, 'Save'))),
    h(Members, { key: 'members', server, services, room }),
    h(Section, { key: 'archive', title: room.archived ? 'Archived' : 'Archive', description: room.archived ? 'Read-only, and in nobody’s menu.' : 'A room can be archived and restored. Chat offers no way to delete one.' },
      h('div', null, h(Button, { variant: 'secondary', icon: room.archived ? 'archive-off' : 'archive', disabled: busy, onClick: archive }, room.archived ? 'Restore room' : 'Archive room'))));
}

/** `powers`: whether administrator powers are on, which changes what one may do. */
function RoomPanel({ server, services, roomId, groups, powers }) {
  const groupId = groups.find((g) => g.items.some((i) => i.id === roomId))?.id;
  const [version, setVersion] = useState(0);
  const read = useRead(() => services.layout.room(roomId), `${roomId} ${version} ${powers}`);
  if (read.error) return h(EmptyState, { icon: 'alert-triangle', title: 'The room couldn’t be read', actions: h(Button, { icon: 'refresh', onClick: read.reload }, 'Retry') });
  if (read.value === undefined) return h(Loading, { label: 'Reading the room' });
  if (!read.value) return h(EmptyState, { icon: 'hash', title: 'No such room' });
  if (!read.value.manage) return h(EmptyState, { icon: 'lock', title: 'You can’t change this room', description: 'Administrator powers may be off.' });
  // A new form after each save, filled with what the server keeps.
  return h(RoomForm, { key: `${roomId} ${version} ${groupId} ${powers}`, server, services, room: read.value, groups, groupId, reload: () => setVersion((n) => n + 1) });
}

// ---- a group ----
function GroupForm({ services, group, show }) {
  const saved = { name: group?.name ?? '', description: group?.description ?? '' };
  const { draft, set, busy, run } = useDraft(saved);
  const change = changes(saved, draft);
  const changed = Object.keys(change).length > 0;
  const problem = groupProblem(draft);
  const save = (e) => {
    e.preventDefault();
    if (problem || busy || (group && !changed)) return;
    run(async () => {
      await services.adminRooms.run((api) => (group ? api.updateGroup(group.id, change) : api.createGroup({ name: draft.name.trim(), description: draft.description.trim() })));
      if (group) getApi().toast.success('Group saved.'); else show(adminPath());
    }, group ? 'The group couldn’t be saved.' : 'The group couldn’t be created.');
  };
  const remove = async () => {
    const sure = await getApi().ui.confirm({ title: `Delete the group “${group.name}”?`, message: 'It is empty. This can’t be undone.', confirmLabel: 'Delete', danger: true });
    if (sure) run(async () => { await services.adminRooms.run((api) => api.deleteGroup(group.id)); show(adminPath()); }, 'The group couldn’t be deleted.');
  };
  return body(
    h('form', { key: 'form', onSubmit: save, style: { display: 'flex', flexDirection: 'column', gap: 14 } },
      h(Field, { label: 'Name' }, h(Input, { value: draft.name, onChange: set('name'), 'aria-label': 'Name', autoComplete: 'off', autoFocus: !group })),
      h(Field, { label: 'Description' }, h(Textarea, { value: draft.description, onChange: set('description'), rows: 3, 'aria-label': 'Description' })),
      draft.name.trim() ? problemLine(problem) : null,
      h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !!problem || (!!group && !changed) }, group ? 'Save' : 'Create group'))),
    group ? h(Section, { key: 'delete', title: 'Delete', description: group.items.length ? 'Only an empty group can be deleted. Archived rooms count: move them first.' : undefined },
      h('div', null, h(Button, { variant: 'destructive', icon: 'trash', disabled: busy || group.items.length > 0, onClick: remove }, 'Delete group'))) : null);
}

// ---- a sidebar link ----
function LinkForm({ services, link, groups, groupId, show }) {
  const saved = { label: link?.label ?? '', url: link?.url ?? '', group: groupId || groups[0]?.id || '' };
  const { draft, set, busy, run } = useDraft(saved);
  const change = changes(saved, draft);
  const changed = Object.keys(change).length > 0;
  const problem = linkProblem(draft);
  const save = (e) => {
    e.preventDefault();
    if (problem || busy || (link && !changed)) return;
    run(async () => {
      const { group, ...fields } = change;
      await services.adminRooms.run(async (api) => {
        if (!link) return api.createLink({ groupId: draft.group, label: draft.label.trim(), url: draft.url.trim() });
        if (Object.keys(fields).length) await api.updateLink(link.id, fields);
        return group ? api.moveItem({ kind: 'link', id: link.id }, group) : null;
      });
      if (link) getApi().toast.success('Link saved.'); else show(adminPath());
    }, link ? 'The link couldn’t be saved.' : 'The link couldn’t be created.');
  };
  const remove = async () => {
    const sure = await getApi().ui.confirm({ title: `Delete the link “${link.label}”?`, message: 'It leaves everyone’s menu.', confirmLabel: 'Delete', danger: true });
    if (sure) run(async () => { await services.adminRooms.run((api) => api.deleteLink(link.id)); show(adminPath()); }, 'The link couldn’t be deleted.');
  };
  return body(
    h('form', { key: 'form', onSubmit: save, style: { display: 'flex', flexDirection: 'column', gap: 14 } },
      h(Field, { label: 'Name' }, h(Input, { value: draft.label, onChange: set('label'), 'aria-label': 'Name', autoComplete: 'off', autoFocus: !link })),
      h(Field, { label: 'Address', hint: 'https://…, or a path on the Chat server starting with /.' }, h(Input, { value: draft.url, onChange: set('url'), 'aria-label': 'Address', autoComplete: 'off', inputMode: 'url' })),
      groupField(groups, draft, set),
      draft.label.trim() && draft.url.trim() ? problemLine(problem) : null,
      h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !!problem || (!!link && !changed) }, link ? 'Save' : 'Create link'))),
    link ? h('div', { key: 'delete' }, h(Button, { variant: 'destructive', icon: 'trash', disabled: busy, onClick: remove }, 'Delete link')) : null);
}

const TITLES = { room: 'Room settings', 'new-room': 'New room', group: 'Group', 'new-group': 'New group', link: 'Link', 'new-link': 'New link' };

/** The panel `route.edit` names: { what, id }. */
export function AdminPanel({ server, services, route, access, mode, narrow, show }) {
  const store = services.adminRooms;
  const { groups } = useSubscription(store, store.get);
  // The page beside it reads the list; a phone shows the panel alone.
  useEffect(() => { if (narrow && !groups && access.rooms) void store.refresh(); }, [store, access.rooms, narrow]);
  const { what, id } = route.edit;
  const panel = (children) => h(Panel, { title: TITLES[what], narrow, onClose: () => show(adminPath()) }, children);
  const gone = (title) => h(EmptyState, { icon: 'alert-triangle', title });
  // A manager of one room alone has no list: the room is all there is.
  if (what === 'room') return panel(h(RoomPanel, { key: id, server, services, roomId: id, groups: groups ?? [], powers: mode.active }));
  if (!access.rooms) return panel(gone('Administrator powers are needed'));
  if (!groups) return panel(h(Loading, { label: 'Reading the rooms' }));
  if (what === 'new-room') return panel(h(NewRoom, { key: id, services, groups, groupId: id, show }));
  if (what === 'new-group') return panel(h(GroupForm, { key: 'new', services, show }));
  if (what === 'group') {
    const group = groups.find((g) => g.id === id);
    return panel(group ? h(GroupForm, { key: `${id} ${group.name} ${group.description}`, services, group, show }) : gone('No such group'));
  }
  if (what === 'new-link') return panel(h(LinkForm, { key: `new ${id}`, services, groups, groupId: id, show }));
  const group = groups.find((g) => g.items.some((i) => i.id === id));
  const link = group?.items.find((i) => i.id === id && i.kind === 'link');
  return panel(link ? h(LinkForm, { key: `${id} ${link.label} ${link.url} ${group.id}`, services, link, groups, groupId: group.id, show }) : gone('No such link'));
}
