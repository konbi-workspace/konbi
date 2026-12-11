// Rooms and groups (SPEC 8, M5): the list as the menu orders it, and what is edited
// beside it: a room with its members, a group, a sidebar link.
import { createElement as h, useEffect, useState } from 'react';
import { Badge, Button, EmptyState, Field, Icon, Input, List, ListRow, Loading, RowAction, Section, Select, SettingRow, Switch, Textarea } from '@plugin-host/ui';
import { DEFAULT_THREADING, THREADING, changes, groupProblem, interval, linkProblem, roomProblem, slowOptions, step } from '../lib/admin.js';
import { getApi } from '../lib/host.js';
import { adminPath } from '../lib/route.js';
import { Finder, Person, bar, barText, body, clip, failed, fields, note, problemLine, useDraft, useRead } from './admin-form.js';
import { useSubscription } from './hooks.js';
import { Panel } from './panel.js';
import { Menu as Popup } from './popover.js';
import { useWho } from './room.js';
import { line, muted } from './parts.js';
import { tr } from '../lib/i18n.js';

const MOST_MEMBERS = 50;

// ---- the list ----
const tags = (item) => (item.kind === 'link' ? [] : [
  item.archived ? { tone: 'neutral', text: tr('Archived') } : null,
  item.universal ? { tone: 'info', text: tr('Everyone') } : null,
  item.slow ? { tone: 'warning', text: tr('Slow: {0}', interval(item.slow)) } : null,
].filter(Boolean));

function Group({ group, groups, index, store, route, narrow, show }) {
  const [menu, setMenu] = useState(null);                 // { anchor, label, items }
  const change = (work, wrong) => store.run(work).catch((error) => failed(wrong, error));
  const open = (what, id) => show(adminPath(what, id));

  const groupItems = () => {
    const up = step(groups, index, -1);
    const down = step(groups, index, 1);
    const move = (to) => change((api) => api.moveGroup(group.id, to.before?.id), tr('The group couldn’t be moved.'));
    return [
      group.mayCreate ? { icon: 'hash', label: tr('New room'), onClick: () => open('new-room', group.id) } : null,
      { icon: 'link', label: tr('New link'), onClick: () => open('new-link', group.id) },
      up ? { icon: 'arrow-up', label: tr('Move up'), onClick: () => move(up) } : null,
      down ? { icon: 'arrow-down', label: tr('Move down'), onClick: () => move(down) } : null,
      { icon: 'pencil', label: tr('Edit group'), onClick: () => open('group', group.id) },
    ].filter(Boolean);
  };
  const rowItems = (item, at) => {
    const up = step(group.items, at, -1);
    const down = step(group.items, at, 1);
    const move = (to) => change((api) => api.moveItem(item, group.id, to.before), tr('{0} couldn’t be moved.', item.kind === 'room' ? tr('The room') : tr('The link')));
    return [
      { icon: 'pencil', label: item.kind === 'room' ? tr('Room settings') : tr('Edit link'), onClick: () => open(item.kind, item.id) },
      up ? { icon: 'arrow-up', label: tr('Move up'), onClick: () => move(up) } : null,
      down ? { icon: 'arrow-down', label: tr('Move down'), onClick: () => move(down) } : null,
    ].filter(Boolean);
  };
  const more = (label, items) => (e) => setMenu({ anchor: e.currentTarget, label, items: items() });

  return h('section', { 'aria-label': group.name, 'data-group': group.name },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '14px 12px 6px 16px', borderBottom: line } },
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('h2', { style: { margin: 0, fontSize: 14, fontWeight: 600, ...clip } }, group.name),
        group.description ? h('p', { style: { margin: '2px 0 0', fontSize: 12, color: muted, ...clip } }, group.description) : null),
      group.mayCreate ? h(RowAction, { icon: 'plus', label: tr('New room in {0}', group.name), onClick: () => open('new-room', group.id) }) : null,
      h(RowAction, { icon: 'dots', label: tr('Group {0}', group.name), onClick: more(tr('Group {0}', group.name), groupItems) })),
    group.items.length ? h(List, { label: tr('Rooms in {0}', group.name) }, group.items.map((item, at) => {
      const name = item.kind === 'room' ? item.name : item.label;
      return h(ListRow, {
        key: item.id, icon: h(Icon, { name: item.kind === 'link' ? 'external-link' : item.archived ? 'archive' : 'hash' }),
        title: name, subtitle: (item.kind === 'link' ? item.url : item.description) || undefined,
        selected: route.edit?.id === item.id, onClick: () => open(item.kind, item.id),
        actions: [
          // A narrow window keeps the names: the badges are in each room's settings.
          ...(narrow ? [] : tags(item).map((t) => h(Badge, { key: t.text, tone: t.tone }, t.text))),
          h(RowAction, { key: 'more', icon: 'dots', label: tr('Actions for {0}', name), onClick: more(name, () => rowItems(item, at)) }),
        ],
      });
    })) : h('p', { style: { margin: 0, padding: '10px 16px', fontSize: 13, color: muted, borderBottom: line } }, tr('No rooms yet.')),
    menu ? h(Popup, { ...menu, onClose: () => setMenu(null) }) : null);
}

/** `layout`: what the menu shows, as a text that changes when it does. */
export function RoomList({ services, route, layout, narrow, show }) {
  const store = services.adminRooms;
  const { groups, error } = useSubscription(store, store.get);
  useEffect(() => { void store.refresh(); }, [store, layout]);
  const top = bar(barText(tr('Rooms and groups, in the order of everyone’s menu.')),
    h(Button, { key: 'new', size: 'sm', variant: 'secondary', icon: 'folder-plus', onClick: () => show(adminPath('new-group')) }, tr('New group')));
  if (!groups) {
    return error ? h(EmptyState, { icon: 'alert-triangle', title: tr('The rooms couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: () => store.refresh() }, tr('Retry')) })
      : h(Loading, { label: tr('Reading the rooms') });
  }
  if (!groups.length) return h(EmptyState, { icon: 'folder', title: tr('No room groups yet'), description: tr('Every room belongs to a group.'), actions: h(Button, { onClick: () => show(adminPath('new-group')) }, tr('New group')) });
  return h('div', { style: { paddingBottom: 24 } }, top, groups.map((group, index) => h(Group, { key: group.id, group, groups, index, store, route, narrow, show })));
}

// ---- a room's panel and the others ----
const groupField = (groups, draft, set) => h(Field, { label: tr('Group') },
  h(Select, { block: true, 'aria-label': tr('Group'), value: draft.group, options: groups.map((g) => ({ value: g.id, label: g.name })), onChange: set('group') }));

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

const threadingRow = (draft, set) => h(SettingRow, { label: tr('Threads'), htmlFor: 'room-threads', description: THREADING.find((t) => t.value === draft.threading)?.description },
  h(Select, { id: 'room-threads', value: draft.threading, options: THREADING, onChange: set('threading') }));

const universalRow = (draft, set) => h(SettingRow, { label: tr('Everyone is in it'), htmlFor: 'room-universal', description: tr('Whoever may join is a member, and can’t leave.') },
  h(Switch, { id: 'room-universal', label: tr('Everyone is in it'), checked: draft.universal, onChange: set('universal') }));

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
    }, tr('The room couldn’t be created.'));
  };
  return body(h('form', { key: 'form', onSubmit: create, style: fields },
    h(Field, { label: tr('Name'), hint: tr('At most 30 characters, different from every other room’s.') }, h(Input, { value: draft.name, onChange: set('name'), 'aria-label': tr('Name'), autoComplete: 'off', autoFocus: true })),
    h(Field, { label: tr('Description') }, h(Textarea, { value: draft.description, onChange: set('description'), rows: 3, 'aria-label': tr('Description') })),
    groupField(groups, draft, set),
    h('div', null, universalRow(draft, set), threadingRow(draft, set)),
    draft.name.trim() ? problemLine(problem) : null,
    h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !!problem || !draft.group }, tr('Create room')))));
}

function Members({ server, services, room }) {
  const who = useWho(server, services);
  const members = useRead(() => services.directory.listRoomMembers(room.id, '', MOST_MEMBERS, 0), `${room.id} ${room.universal}`);
  const [busy, setBusy] = useState(null);
  const change = (id, work, wrong) => {
    setBusy(id);
    return work().then(() => { members.reload(); }).catch((error) => { failed(wrong, error); return false; }).finally(() => setBusy(null));
  };
  const add = (m) => change(m.id, () => services.rooms.addMember({ roomId: room.id, userId: m.id }), tr('{0} couldn’t be added.', m.displayName));
  const remove = async (m) => {
    const sure = await getApi().ui.confirm({ title: tr('Remove {0} from #{1}?', m.displayName, room.name), message: tr('They can join again if the room lets them.'), confirmLabel: tr('Remove'), danger: true });
    if (sure) await change(m.id, () => services.rooms.removeMember({ roomId: room.id, userId: m.id }), tr('{0} couldn’t be removed.', m.displayName));
  };

  const list = members.value?.members;
  const total = members.value?.totalCount ?? list?.length;
  return h(Section, { title: total === undefined ? tr('Members') : tr('Members ({0})', total) },
    room.universal ? note(tr('Everyone who may join is a member.'))
      : h(Finder, { server, services, label: tr('Add someone'), button: tr('Add'), bots: true, except: new Set((list ?? []).map((m) => m.id)), busy, onPick: add }),
    members.error ? problemLine(tr('The members couldn’t be read.')) : !list ? h(Loading, { label: tr('Reading members') })
      : h('div', { 'data-testid': 'members' }, list.map((m) => h(Person, { key: m.id, person: who(m.id, m) },
        room.universal ? null : h(RowAction, { icon: 'user-minus', label: tr('Remove {0}', m.displayName), danger: true, onClick: () => remove(m) }))),
      list.length ? null : note(tr('Nobody has been added.'))),
    list && total > list.length ? note(tr('The first {0} are shown.', list.length)) : null);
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
      getApi().toast.success(tr('Room saved.'));
      reload();
    }, tr('The room couldn’t be saved.'));
  };
  const archive = async () => {
    if (!room.archived) {
      const sure = await getApi().ui.confirm({ title: tr('Archive #{0}?', room.name), message: tr('It leaves everyone’s menu and search, and nothing more can be written. Members and messages are kept.'), confirmLabel: tr('Archive'), danger: true });
      if (!sure) return;
    }
    run(async () => {
      await (room.archived ? services.rooms.unarchiveRoom(room.id) : services.rooms.archiveRoom(room.id));
      await services.adminRooms.refresh();
      reload();
    }, room.archived ? tr('The room couldn’t be restored.') : tr('The room couldn’t be archived.'));
  };
  return body(
    h('form', { key: 'form', onSubmit: save, style: fields },
      h(Field, { label: tr('Name') }, h(Input, { value: draft.name, onChange: set('name'), 'aria-label': tr('Name'), autoComplete: 'off' })),
      h(Field, { label: tr('Description') }, h(Textarea, { value: draft.description, onChange: set('description'), rows: 3, 'aria-label': tr('Description') })),
      groups.length && groupId ? groupField(groups, draft, set) : null,
      h('div', null,
        universalRow(draft, set),
        threadingRow(draft, set),
        h(SettingRow, { label: tr('Slow mode'), htmlFor: 'room-slow', description: tr('The wait between one person’s messages.') },
          h(Select, { id: 'room-slow', value: draft.slow, options: slowOptions(room.slow), onChange: set('slow') })),
        draft.threadSlow === undefined ? null : h(SettingRow, { label: tr('Slow mode in threads'), htmlFor: 'room-thread-slow' },
          h(Select, { id: 'room-thread-slow', value: draft.threadSlow, options: slowOptions(room.threadSlow), onChange: set('threadSlow') })),
        draft.events === undefined ? null : h(SettingRow, { label: tr('Show who joins and leaves'), htmlFor: 'room-events' },
          h(Switch, { id: 'room-events', label: tr('Show who joins and leaves'), checked: draft.events, onChange: set('events') }))),
      problemLine(problem),
      h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !changed || !!problem }, tr('Save')))),
    h(Members, { key: 'members', server, services, room }),
    h(Section, { key: 'archive', title: room.archived ? tr('Archived') : tr('Archive'), description: room.archived ? tr('Read-only, and in nobody’s menu.') : tr('A room can be archived and restored. Chat offers no way to delete one.') },
      h('div', null, h(Button, { variant: 'secondary', icon: room.archived ? 'archive-off' : 'archive', disabled: busy, onClick: archive }, room.archived ? tr('Restore room') : tr('Archive room')))));
}

/** `powers`: whether administrator powers are on, which changes what one may do. */
function RoomPanel({ server, services, roomId, groups, powers }) {
  const groupId = groups.find((g) => g.items.some((i) => i.id === roomId))?.id;
  const [version, setVersion] = useState(0);
  const read = useRead(() => services.layout.room(roomId), `${roomId} ${version} ${powers}`);
  if (read.error) return h(EmptyState, { icon: 'alert-triangle', title: tr('The room couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: read.reload }, tr('Retry')) });
  if (read.value === undefined) return h(Loading, { label: tr('Reading the room') });
  if (!read.value) return h(EmptyState, { icon: 'hash', title: tr('No such room') });
  if (!read.value.manage) return h(EmptyState, { icon: 'lock', title: tr('You can’t change this room'), description: tr('Administrator powers may be off.') });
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
      if (group) getApi().toast.success(tr('Group saved.')); else show(adminPath('rooms'));
    }, group ? tr('The group couldn’t be saved.') : tr('The group couldn’t be created.'));
  };
  const remove = async () => {
    const sure = await getApi().ui.confirm({ title: tr('Delete the group “{0}”?', group.name), message: tr('It is empty. This can’t be undone.'), confirmLabel: tr('Delete'), danger: true });
    if (sure) run(async () => { await services.adminRooms.run((api) => api.deleteGroup(group.id)); show(adminPath('rooms')); }, tr('The group couldn’t be deleted.'));
  };
  return body(
    h('form', { key: 'form', onSubmit: save, style: fields },
      h(Field, { label: tr('Name') }, h(Input, { value: draft.name, onChange: set('name'), 'aria-label': tr('Name'), autoComplete: 'off', autoFocus: !group })),
      h(Field, { label: tr('Description') }, h(Textarea, { value: draft.description, onChange: set('description'), rows: 3, 'aria-label': tr('Description') })),
      draft.name.trim() ? problemLine(problem) : null,
      h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !!problem || (!!group && !changed) }, group ? tr('Save') : tr('Create group')))),
    group ? h(Section, { key: 'delete', title: tr('Delete'), description: group.items.length ? tr('Only an empty group can be deleted. Archived rooms count: move them first.') : undefined },
      h('div', null, h(Button, { variant: 'destructive', icon: 'trash', disabled: busy || group.items.length > 0, onClick: remove }, tr('Delete group')))) : null);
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
      if (link) getApi().toast.success(tr('Link saved.')); else show(adminPath('rooms'));
    }, link ? tr('The link couldn’t be saved.') : tr('The link couldn’t be created.'));
  };
  const remove = async () => {
    const sure = await getApi().ui.confirm({ title: tr('Delete the link “{0}”?', link.label), message: tr('It leaves everyone’s menu.'), confirmLabel: tr('Delete'), danger: true });
    if (sure) run(async () => { await services.adminRooms.run((api) => api.deleteLink(link.id)); show(adminPath('rooms')); }, tr('The link couldn’t be deleted.'));
  };
  return body(
    h('form', { key: 'form', onSubmit: save, style: fields },
      h(Field, { label: tr('Name') }, h(Input, { value: draft.label, onChange: set('label'), 'aria-label': tr('Name'), autoComplete: 'off', autoFocus: !link })),
      h(Field, { label: tr('Address'), hint: 'https://…, or a path on the Chat server starting with /.' }, h(Input, { value: draft.url, onChange: set('url'), 'aria-label': tr('Address'), autoComplete: 'off', inputMode: 'url' })),
      groupField(groups, draft, set),
      draft.label.trim() && draft.url.trim() ? problemLine(problem) : null,
      h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !!problem || (!!link && !changed) }, link ? tr('Save') : tr('Create link')))),
    link ? h('div', { key: 'delete' }, h(Button, { variant: 'destructive', icon: 'trash', disabled: busy, onClick: remove }, tr('Delete link'))) : null);
}

const TITLES = { room: tr('Room settings'), 'new-room': tr('New room'), group: tr('Group'), 'new-group': tr('New group'), link: tr('Link'), 'new-link': tr('New link') };

/** The panel `route.edit` names: { what, id }. */
export function RoomsPanel({ server, services, route, access, mode, narrow, show }) {
  const store = services.adminRooms;
  const { groups } = useSubscription(store, store.get);
  // The page beside it reads the list; a phone shows the panel alone.
  useEffect(() => { if (narrow && !groups && access.rooms) void store.refresh(); }, [store, access.rooms, narrow]);
  const { what, id } = route.edit;
  const panel = (children) => h(Panel, { title: TITLES[what], narrow, onClose: () => show(adminPath('rooms')) }, children);
  const gone = (title) => h(EmptyState, { icon: 'alert-triangle', title });
  // A manager of one room alone has no list: the room is all there is.
  if (what === 'room') return panel(h(RoomPanel, { key: id, server, services, roomId: id, groups: groups ?? [], powers: mode.active }));
  if (!access.rooms) return panel(gone(tr('Administrator powers are needed')));
  if (!groups) return panel(h(Loading, { label: tr('Reading the rooms') }));
  if (what === 'new-room') return panel(h(NewRoom, { key: id, services, groups, groupId: id, show }));
  if (what === 'new-group') return panel(h(GroupForm, { key: 'new', services, show }));
  if (what === 'group') {
    const group = groups.find((g) => g.id === id);
    return panel(group ? h(GroupForm, { key: `${id} ${group.name} ${group.description}`, services, group, show }) : gone(tr('No such group')));
  }
  if (what === 'new-link') return panel(h(LinkForm, { key: `new ${id}`, services, groups, groupId: id, show }));
  const group = groups.find((g) => g.items.some((i) => i.id === id));
  const link = group?.items.find((i) => i.id === id && i.kind === 'link');
  return panel(link ? h(LinkForm, { key: `${id} ${link.label} ${link.url} ${group.id}`, services, link, groups, groupId: group.id, show }) : gone(tr('No such link')));
}
