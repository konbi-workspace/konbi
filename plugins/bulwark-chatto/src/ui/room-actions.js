// The buttons in a conversation's header (SPEC 7.1): pinned messages, members, and the
// rest in a menu.
import { useShellExtras } from '../lib/shell-header.js';
import { createElement as h, useState } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import { adminPath, panelPath, pathFor } from '../lib/route.js';
import { PinsButton } from './pins.js';
import { Menu as Popup } from './popover.js';
import { useRoom } from './room.js';
import { tr } from '../lib/i18n.js';

/** `row`: the conversation in the menu; `onLeave` when it can be left; `onMeet` when it can hold a meeting. */
export function RoomActions({ server, services, row, route, show, onLeave, onMeet }) {
  const [more, setMore] = useState(null);
  const rules = useRoom(server, row.id);
  const channel = row.kind !== 'dm';
  const toggle = (panel, who) => show(route.panel === panel ? pathFor(row) : panelPath(row, panel, who));
  const other = !channel && row.members.length === 1 ? row.members[0].id : null;
  const items = [
    channel ? { icon: 'speakerphone', label: tr('Room notice'), onClick: () => show(panelPath(row, 'notice')) } : null,
    channel && rules?.invite ? { icon: 'user-plus', label: tr('Invite people'), onClick: () => show(panelPath(row, 'invite')) } : null,
    { icon: 'bell', label: tr('Notification rules'), onClick: () => show(`notifications/settings/room/${encodeURIComponent(row.id)}`) },
    channel && rules?.configure ? { icon: 'settings', label: tr('Room settings'), onClick: () => show(adminPath('room', row.id)) } : null,
    onLeave ? { icon: 'logout', label: tr('Leave room'), danger: true, onClick: onLeave } : null,
  ].filter(Boolean);
  const shown = [
    onMeet ? h(ToolbarButton, { icon: 'video', label: tr('Meeting'), onClick: onMeet }) : null,
    h(ToolbarButton, { icon: 'search', label: tr('Search here'), onClick: () => show(`search/in/${encodeURIComponent(row.id)}`) }),
    other ? h(ToolbarButton, { icon: 'user-circle', label: tr('Profile'), onClick: () => toggle('who', other) })
      : h(ToolbarButton, { icon: 'users', label: tr('Members'), onClick: () => toggle('members') }),
    { props: { items: items.map((item) => ({ ...item, onSelect: () => item.onClick() })) } },
  ];
  // On a phone these are in the webmail's header (lib/shell-header.js).
  const inShell = useShellExtras(shown);
  if (inShell) return channel ? h(PinsButton, { key: `pins ${row.id}`, server, services, roomId: row.id, active: route.panel === 'pins', onClick: () => toggle('pins') }) : null;
  return [
    onMeet ? h(ToolbarButton, { key: 'meet', icon: 'video', label: tr('Meeting'), compact: true, onClick: onMeet }) : null,
    h(ToolbarButton, { key: 'search', icon: 'search', label: tr('Search here'), compact: true, onClick: () => show(`search/in/${encodeURIComponent(row.id)}`) }),
    channel ? h(PinsButton, { key: `pins ${row.id}`, server, services, roomId: row.id, active: route.panel === 'pins', onClick: () => toggle('pins') }) : null,
    other ? h(ToolbarButton, { key: 'who', icon: 'user-circle', label: tr('Profile'), compact: true, active: route.panel === 'who', onClick: () => toggle('who', other) })
      : h(ToolbarButton, { key: 'members', icon: 'users', label: tr('Members'), compact: true, active: route.panel === 'members' || route.panel === 'who', onClick: () => toggle('members') }),
    h(ToolbarButton, { key: 'more', icon: 'dots', label: tr('Room'), compact: true, onClick: (e) => setMore(e.currentTarget) }),
    more ? h(Popup, { key: 'menu', anchor: more, label: tr('Room'), onClose: () => setMore(null), items }) : null,
  ];
}
