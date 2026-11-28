// Administration (SPEC 7.1, 8 M5), in the conversation's place: the administrator
// powers' switch, and the rooms and groups as the menu orders them. Editing happens
// beside the list (admin-panels.js).
import { createElement as h, useEffect, useState } from 'react';
import { Badge, Button, Checkbox, EmptyState, Icon, InfoBar, List, ListRow, Loading, RowAction } from '@plugin-host/ui';
import { interval, privilegedPrompt, roleName, step, why } from '../lib/admin.js';
import { getApi } from '../lib/host.js';
import { adminPath } from '../lib/route.js';
import { timeLabel } from '../lib/timeline.js';
import { useSubscription } from './hooks.js';
import { Menu as Popup } from './popover.js';
import { Screen, Toolbar } from './screen.js';
import { line, muted } from './parts.js';

export const failed = (text, error) => getApi().toast.error(why(text, error));

/** `mode`: lib/admin.js privilege(). */
export function PrivilegeBar({ server, mode }) {
  const [left, setLeft] = useState([]);                   // roles not to turn on
  const [busy, setBusy] = useState(false);
  if (!mode.active && !mode.available) return null;
  const set = (active, roles) => {
    setBusy(true);
    server.setPrivilegedMode(active, roles)
      .catch((error) => failed(active ? 'Administrator powers couldn’t be turned on.' : 'Administrator powers couldn’t be turned off.', error))
      .finally(() => setBusy(false));
  };
  if (mode.active) {
    return h('div', { 'data-testid': 'powers', 'data-on': 'true' }, h(InfoBar, { compact: true, tone: 'warning', icon: 'shield-check', title: mode.until ? `Administrator powers are on until ${timeLabel(new Date(mode.until))}.` : 'Administrator powers are on.' },
      h(Button, { size: 'sm', variant: 'secondary', busy, onClick: () => set(false) }, 'Turn off')));
  }
  const chosen = mode.roles.filter((r) => !left.includes(r));
  const turnOn = async () => {
    const sure = await getApi().ui.confirm({ ...privilegedPrompt(chosen), confirmLabel: 'Turn on' });
    if (sure) set(true, chosen.length ? chosen : undefined);
  };
  return h('div', { 'data-testid': 'powers' }, h(InfoBar, { compact: true, tone: 'info', icon: 'shield', title: 'Administrator powers are off.' },
    mode.roles.length > 1 ? mode.roles.map((r) => h(Checkbox, { key: r, label: roleName(r), checked: !left.includes(r), disabled: busy, onChange: (on) => setLeft(on ? left.filter((x) => x !== r) : [...left, r]) })) : null,
    h(Button, { size: 'sm', busy, disabled: mode.roles.length > 0 && !chosen.length, onClick: turnOn }, 'Turn on')));
}

const tags = (item) => (item.kind === 'link' ? [] : [
  item.archived ? { tone: 'neutral', text: 'Archived' } : null,
  item.universal ? { tone: 'info', text: 'Everyone' } : null,
  item.slow ? { tone: 'warning', text: `Slow: ${interval(item.slow)}` } : null,
].filter(Boolean));

function Group({ group, groups, index, store, route, narrow, show }) {
  const [menu, setMenu] = useState(null);                 // { anchor, label, items }
  const change = (work, wrong) => store.run(work).catch((error) => failed(wrong, error));
  const open = (what, id) => show(adminPath(what, id));

  const groupItems = () => {
    const up = step(groups, index, -1);
    const down = step(groups, index, 1);
    const move = (to) => change((api) => api.moveGroup(group.id, to.before?.id), 'The group couldn’t be moved.');
    return [
      group.mayCreate ? { icon: 'hash', label: 'New room', onClick: () => open('new-room', group.id) } : null,
      { icon: 'link', label: 'New link', onClick: () => open('new-link', group.id) },
      up ? { icon: 'arrow-up', label: 'Move up', onClick: () => move(up) } : null,
      down ? { icon: 'arrow-down', label: 'Move down', onClick: () => move(down) } : null,
      { icon: 'pencil', label: 'Edit group', onClick: () => open('group', group.id) },
    ].filter(Boolean);
  };
  const rowItems = (item, at) => {
    const up = step(group.items, at, -1);
    const down = step(group.items, at, 1);
    const move = (to) => change((api) => api.moveItem(item, group.id, to.before), `${item.kind === 'room' ? 'The room' : 'The link'} couldn’t be moved.`);
    return [
      { icon: 'pencil', label: item.kind === 'room' ? 'Room settings' : 'Edit link', onClick: () => open(item.kind, item.id) },
      up ? { icon: 'arrow-up', label: 'Move up', onClick: () => move(up) } : null,
      down ? { icon: 'arrow-down', label: 'Move down', onClick: () => move(down) } : null,
    ].filter(Boolean);
  };
  const more = (label, items) => (e) => setMenu({ anchor: e.currentTarget, label, items: items() });

  return h('section', { 'aria-label': group.name, 'data-group': group.name },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '14px 12px 6px 16px', borderBottom: line } },
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('h2', { style: { margin: 0, fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, group.name),
        group.description ? h('p', { style: { margin: '2px 0 0', fontSize: 12, color: muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, group.description) : null),
      group.mayCreate ? h(RowAction, { icon: 'plus', label: `New room in ${group.name}`, onClick: () => open('new-room', group.id) }) : null,
      h(RowAction, { icon: 'dots', label: `Group ${group.name}`, onClick: more(`Group ${group.name}`, groupItems) })),
    group.items.length ? h(List, { label: `Rooms in ${group.name}` }, group.items.map((item, at) => {
      const name = item.kind === 'room' ? item.name : item.label;
      return h(ListRow, {
        key: item.id, icon: h(Icon, { name: item.kind === 'link' ? 'external-link' : item.archived ? 'archive' : 'hash' }),
        title: name, subtitle: (item.kind === 'link' ? item.url : item.description) || undefined,
        selected: route.edit?.id === item.id, onClick: () => open(item.kind, item.id),
        actions: [
          // A narrow window keeps the names: the badges are in each room's settings.
          ...(narrow ? [] : tags(item).map((t) => h(Badge, { key: t.text, tone: t.tone }, t.text))),
          h(RowAction, { key: 'more', icon: 'dots', label: `Actions for ${name}`, onClick: more(name, () => rowItems(item, at)) }),
        ],
      });
    })) : h('p', { style: { margin: 0, padding: '10px 16px', fontSize: 13, color: muted, borderBottom: line } }, 'No rooms yet.'),
    menu ? h(Popup, { ...menu, onClose: () => setMenu(null) }) : null);
}

function Rooms({ store, route, narrow, show }) {
  const { groups, error } = useSubscription(store, store.get);
  if (!groups) {
    return error ? h(EmptyState, { icon: 'alert-triangle', title: 'The rooms couldn’t be read', actions: h(Button, { icon: 'refresh', onClick: () => store.refresh() }, 'Retry') })
      : h(Loading, { label: 'Reading the rooms' });
  }
  if (!groups.length) return h(EmptyState, { icon: 'folder', title: 'No room groups yet', description: 'Every room belongs to a group.', actions: h(Button, { onClick: () => show(adminPath('new-group')) }, 'New group') });
  return h('div', { style: { paddingBottom: 24 } }, groups.map((group, index) => h(Group, { key: group.id, group, groups, index, store, route, narrow, show })));
}

/**
 * `access`: lib/admin.js adminAccess(); `mode`: privilege(); `layout`: what the menu
 * shows, as a text that changes when it does.
 */
export function Administration({ server, services, route, access, mode, layout, narrow, onMenu, show }) {
  const store = services.adminRooms;
  useEffect(() => { if (access.rooms) void store.refresh(); }, [store, access.rooms, layout]);
  const toolbar = h('div', { style: { flex: 'none' } },
    h(PrivilegeBar, { server, mode }),
    access.rooms ? h(Toolbar, null,
      h('span', { style: { flex: 1, fontSize: 13, color: muted } }, 'Rooms and groups, in the order of everyone’s menu.'),
      h(Button, { size: 'sm', variant: 'secondary', icon: 'folder-plus', onClick: () => show(adminPath('new-group')) }, 'New group')) : null);
  return h(Screen, { title: 'Administration', narrow, onMenu, toolbar },
    access.rooms ? h(Rooms, { store, route, narrow, show })
      : h(EmptyState, mode.available && !mode.active ? { icon: 'shield', title: 'Turn on administrator powers', description: 'Managing rooms and groups needs them.' }
        : { icon: 'lock', title: 'Nothing to manage here', description: 'Your account may not manage the server’s rooms.' }));
}
