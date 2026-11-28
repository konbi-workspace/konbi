// Chat's menu and a room's header (SPEC 7.1), for the app and for the design page.
import { createElement as h, useState } from 'react';
import { SearchInput, ToolbarButton, ToolbarSpacer, Icon } from '@plugin-host/ui';
import { Face, Group, NavRow, StatusMark, line, mix, muted, plainButton } from './parts.js';

export const side = 'var(--color-secondary, var(--color-background))';
export const header = { display: 'flex', alignItems: 'center', gap: 6, height: 56, flex: 'none', boxSizing: 'border-box', padding: '0 10px 0 16px', borderBottom: line };

/**
 * `top`: rows above the groups. `sections`: [{ id, label, action, rows }], rows being
 * NavRow's properties with a key. `me`: { person, status, mark, onClick } at the bottom;
 * a press on it opens one's status.
 */
export function Menu({ narrow, query, onQuery, actions, top = [], sections, empty, me, meActions, onClose }) {
  return h('nav', { 'aria-label': 'Chat', style: { width: narrow ? '100%' : 256, flex: narrow ? 1 : '0 0 256px', display: 'flex', flexDirection: 'column', background: side, borderInlineEnd: narrow ? 0 : line, minWidth: 0 } },
    // On a phone the app already names the page above: no second title without buttons.
    narrow && !actions && !onClose ? null : h('div', { style: { ...header, padding: '0 8px 0 14px', fontWeight: 600, fontSize: 15 } },
      narrow && onClose ? h(ToolbarButton, { icon: 'x', label: 'Close', compact: true, onClick: onClose }) : null,
      h('span', { style: { flex: 1 } }, 'Chat'),
      actions),
    h('div', { style: { padding: '10px 10px 0' } }, h(SearchInput, { value: query, onChange: onQuery, placeholder: 'Jump to…', label: 'Jump to a room or person', className: 'w-full' })),
    h('div', { style: { flex: 1, overflowY: 'auto', padding: '6px 0' } },
      top.map(({ key, ...row }) => h(NavRow, { key, ...row })),
      sections.map((s) => h(Group, { key: s.id, label: s.label, action: s.action }, s.rows.map(({ key, ...row }) => h(NavRow, { key, ...row })))),
      empty ? h('p', { style: { padding: '12px 14px', margin: 0, color: muted, fontSize: 13 } }, empty) : null),
    me ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, paddingInlineEnd: meActions ? 8 : 0, borderTop: line, fontSize: 13 } },
      h(Me, me), meActions) : null);
}

function Me({ person, status, mark, onClick }) {
  const [over, setOver] = useState(false);
  const inside = [
    h(Face, { key: 'face', person, size: 'sm', presence: !!person.presence, ring: 'secondary' }),
    h('span', { key: 'words', style: { flex: 1, minWidth: 0 } },
      h('span', { style: { display: 'flex', alignItems: 'center', gap: 6 } }, h('span', { style: { fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, person.name), h(StatusMark, { status: mark })),
      h('span', { 'data-testid': 'status', style: { display: 'block', color: muted, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, status)),
  ];
  const style = { display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '10px 14px' };
  return onClick ? h('button', { type: 'button', 'data-testid': 'me', 'aria-label': `Your status: ${status}`, 'aria-haspopup': 'dialog', onClick, onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false),
    style: { ...plainButton, ...style, background: over ? mix('--color-muted', 60) : 'transparent' } }, inside) : h('div', { style }, inside);
}

/** A room's header: its sign (# or a face), name, topic, and the buttons given. */
export function RoomHeader({ narrow, onMenu, lead, icon, title, topic, children }) {
  return h('header', { style: { ...header, paddingInlineStart: narrow ? 8 : 16 } },
    narrow ? h(ToolbarButton, { icon: 'menu-2', label: 'Menu', compact: true, onClick: onMenu }) : null,
    lead ?? h('span', { style: { display: 'flex', color: muted } }, h(Icon, { name: icon })),
    h('h1', { style: { margin: 0, fontSize: 16, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, title),
    topic && !narrow ? h('span', { style: { color: muted, fontSize: 13, paddingInlineStart: 10, marginInlineStart: 4, borderInlineStart: line, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } }, topic) : null,
    h(ToolbarSpacer),
    children);
}
