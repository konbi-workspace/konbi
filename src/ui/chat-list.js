// TALK's list of conversations, laid out as a messenger's: rooms and direct messages
// together, the latest first, each with its face, its last message and what is unread.
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useState } from 'react';
import { Icon, ToolbarButton } from '@plugin-host/ui';
import { line, mix, muted, plainButton, StatusMark } from './parts.js';
import { Menu as Popup } from './popover.js';
import { listTime } from '../lib/timeline.js';
import { tr } from '../lib/i18n.js';

export const side = 'var(--color-secondary, var(--color-background))';
const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };
const TINTS = ['#0f766e', '#1d4ed8', '#7c3aed', '#be185d', '#b45309', '#15803d', '#0369a1', '#9f1239'];

/** A room's own colour, the same everywhere. */
export const tint = (id) => TINTS[[...String(id)].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7) % TINTS.length];

export const RoomFace = ({ id, icon = 'hash', size = 46 }) => h('span', { 'aria-hidden': true, style: { width: size, height: size, borderRadius: size / 2, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: tint(id), color: '#fff' } },
  h(Icon, { name: icon, size: size > 36 ? 'lg' : 'md' }));

const Badge = ({ value, quiet }) => h('span', { 'aria-label': value ? tr('{0} unread', value) : tr('Unread'), 'data-count': quiet ? 'others' : 'important', style: { minWidth: value ? 20 : 11, height: value ? 20 : 11, padding: value ? '0 6px' : 0, boxSizing: 'border-box', borderRadius: 10, flex: 'none',
  background: 'var(--color-success)', color: '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' } }, value || null);

function Row({ row }) {
  const [over, setOver] = useState(false);
  return h('button', { type: 'button', onClick: row.onClick, 'aria-current': row.active ? 'page' : undefined, 'data-unread': row.unread || undefined, 'aria-label': row.label, onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false),
    style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 12, width: '100%', boxSizing: 'border-box', padding: '0 12px', height: 70, background: row.active ? mix('--color-muted', 100) : over ? mix('--color-muted', 55) : 'transparent' } },
  row.lead,
  h('span', { style: { flex: 1, minWidth: 0, alignSelf: 'stretch', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 3, borderBottom: line } },
    h('span', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
      h('span', { style: { ...clip, fontSize: 15.5, fontWeight: row.unread ? 700 : 500 } }, row.label), row.mark,
      h('span', { style: { flex: 1 } }),
      row.at ? h('time', { style: { fontSize: 11.5, flex: 'none', color: row.unread ? 'var(--color-success)' : muted, fontWeight: row.unread ? 600 : 400 } }, listTime(new Date(row.at))) : null),
    h('span', { style: { display: 'flex', alignItems: 'center', gap: 8, minHeight: 20 } },
      h('span', { style: { ...clip, flex: 1, fontSize: 13, color: row.unread ? 'var(--color-foreground)' : muted } }, row.preview),
      row.unread ? h(Badge, { value: row.count }) : null)));
}

const FILTERS = [['all', () => true], ['unread', (r) => r.unread], ['rooms', (r) => r.kind !== 'dm'], ['direct', (r) => r.kind === 'dm']];

/**
 * `rows`: [{ id, kind, label, lead, mark, preview, at, unread, count, active, onClick }], in order.
 * `actions`: the header's buttons; `menu`: what its last button offers; `links`: rows below.
 */
export function ChatList({ narrow, query, onQuery, rows, actions, menu = [], links = [], empty, onClose, tabs = null }) {
  const [filter, setFilter] = useState('all');
  const [anchor, setAnchor] = useState(null);
  const keep = FILTERS.find(([id]) => id === filter)[1];
  const shown = rows.filter((r) => keep(r) || r.active);
  const names = { all: tr('All'), unread: tr('Unread'), rooms: tr('Rooms'), direct: tr('Direct') };
  return h('nav', { 'aria-label': 'Chat', style: { width: narrow ? '100%' : 256, flex: narrow ? 1 : '0 0 256px', display: 'flex', flexDirection: 'column', background: side, borderInlineEnd: narrow ? 0 : line, minWidth: 0 } },
    h(ShellBar, { on: narrow, title: 'Chat', lead: onClose ? 'back' : 'none', onBack: onClose, actions: [tabs, actions, { props: { items: menu.filter(Boolean).map((item) => ({ ...item, onSelect: () => item.onClick?.() })) } }], bar: 'div', barProps: { style: { display: 'flex', alignItems: 'center', gap: 2, height: 56, boxSizing: 'border-box', flex: 'none', padding: '0 8px 0 16px', borderBottom: line } } },
      narrow && onClose ? h(ToolbarButton, { icon: 'x', label: tr('Close'), compact: true, onClick: onClose }) : null,
      // On a phone the app already names the page above.
      tabs ?? (narrow ? h('span', { style: { flex: 1 } }) : h('h2', { style: { flex: 1, margin: 0, fontSize: 21, fontWeight: 700 } }, tr('Chats'))),
      actions,
      menu.length ? h(ToolbarButton, { icon: 'edit', label: tr('Menu'), compact: true, onClick: (e) => setAnchor(e.currentTarget) }) : null,
      anchor ? h(Popup, { anchor, label: tr('Menu'), onClose: () => setAnchor(null), items: menu }) : null),
    h('div', { role: 'group', 'aria-label': tr('Filter'), style: { display: 'flex', gap: 4, padding: '10px 8px 8px' } },
      FILTERS.map(([id]) => h('button', { key: id, type: 'button', 'aria-pressed': filter === id, onClick: () => setFilter(id),
        style: { ...plainButton, flex: '1 0 auto', textAlign: 'center', whiteSpace: 'nowrap', padding: '4px 6px', borderRadius: 16, fontSize: 12.5, fontWeight: 500, border: `1px solid ${filter === id ? 'transparent' : 'var(--color-border)'}`,
          background: filter === id ? mix('--color-success', 22) : 'transparent', color: filter === id ? 'var(--color-foreground)' : muted } }, names[id]))),
    h('div', { style: { flex: 1, overflowY: 'auto' } },
      shown.map((row) => h(Row, { key: row.id, row })),
      !shown.length ? h('p', { style: { padding: '16px', margin: 0, color: muted, fontSize: 13, textAlign: 'center' } }, filter === 'unread' ? tr('Everything is read.') : empty) : null,
      links.map((l) => h('button', { key: l.key, type: 'button', onClick: l.onClick, style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 12, width: '100%', boxSizing: 'border-box', padding: '10px 22px', color: muted } },
        h(Icon, { name: l.icon }), h('span', { style: clip }, l.label)))));
}
