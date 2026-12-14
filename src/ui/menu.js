// Chat's menu and a room's header (SPEC 7.1), for the app and for the design page.
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h } from 'react';
import { SearchInput, ToolbarButton, ToolbarSpacer, Icon } from '@plugin-host/ui';
import { Group, NavRow, line, muted } from './parts.js';
import { tr } from '../lib/i18n.js';

export const side = 'var(--color-secondary, var(--color-background))';
export const header = { display: 'flex', alignItems: 'center', gap: 6, height: 56, flex: 'none', boxSizing: 'border-box', padding: '0 10px 0 16px', borderBottom: line };

/**
 * `top`: rows above the groups. `sections`: [{ id, label, action, rows }], rows being
 * NavRow's properties with a key. `foot`: rows held at the bottom.
 */
export function Menu({ narrow, query, onQuery, actions, top = [], sections, empty, foot = [], onClose }) {
  return h('nav', { 'aria-label': 'Chat', style: { width: narrow ? '100%' : 256, flex: narrow ? 1 : '0 0 256px', display: 'flex', flexDirection: 'column', background: side, borderInlineEnd: narrow ? 0 : line, minWidth: 0 } },
    // On a phone the app already names the page above: no second title without buttons.
    narrow && !actions && !onClose ? null : h('div', { style: { ...header, padding: '0 8px 0 14px', fontWeight: 600, fontSize: 15 } },
      narrow && onClose ? h(ToolbarButton, { icon: 'x', label: tr('Close'), compact: true, onClick: onClose }) : null,
      h('span', { style: { flex: 1 } }, 'Chat'),
      actions),
    h('div', { style: { padding: '10px 10px 0' } }, h(SearchInput, { value: query, onChange: onQuery, placeholder: tr('Jump to…'), label: tr('Jump to a room or person'), className: 'w-full' })),
    h('div', { style: { flex: 1, overflowY: 'auto', padding: '6px 0' } },
      // The menu's first level is words only (lip, 2026-12-14); rows in the groups keep theirs.
      top.map(({ key, icon, lead, ...row }) => h(NavRow, { key, ...row })),
      sections.map((s) => h(Group, { key: s.id, label: s.label, action: s.action }, s.rows.map(({ key, ...row }) => h(NavRow, { key, ...row })))),
      empty ? h('p', { style: { padding: '12px 14px', margin: 0, color: muted, fontSize: 13 } }, empty) : null),
    foot.length ? h('div', { style: { flex: 'none', borderTop: line, padding: '6px 0' } }, foot.map(({ key, icon, lead, ...row }) => h(NavRow, { key, ...row }))) : null);
}

/** A room's header: its sign (# or a face), name, topic, and the buttons given. */
export function RoomHeader({ narrow, onMenu, lead, icon, title, topic, children }) {
  return h(ShellBar, { on: narrow, title, lead: 'menu', onMenu, extras: true, actions: children, keepStyle: { display: 'contents' }, bar: 'header', barProps: { style: { ...header, paddingInlineStart: narrow ? 8 : 16 } } },
    narrow ? h(ToolbarButton, { icon: 'menu-2', label: tr('Menu'), compact: true, onClick: onMenu }) : null,
    lead ?? h('span', { style: { display: 'flex', color: muted } }, h(Icon, { name: icon })),
    h('div', { style: { minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1, marginInlineStart: 4 } },
      h('h1', { style: { margin: 0, fontSize: 16, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, title),
      topic && !narrow ? h('span', { style: { color: muted, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } }, topic) : null),
    h(ToolbarSpacer),
    children);
}
