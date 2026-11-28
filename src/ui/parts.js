// Pieces of the Chat screen that the app's UI kit doesn't have: laid out and coloured
// like Drive's menu, with the theme's tokens only.
import { createElement as h, useState } from 'react';
import { Avatar, Icon } from '@plugin-host/ui';

export const mix = (token, percent) => `color-mix(in srgb, var(${token}) ${percent}%, transparent)`;
export const muted = 'var(--color-muted-foreground)';
/** The column under the faces, where a row's time stands. */
export const gutter = { width: 32, flex: 'none', fontSize: 11, color: muted, textAlign: 'center', whiteSpace: 'nowrap' };
export const line = '1px solid var(--color-border)';
const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };
export const plainButton = { border: 0, background: 'none', padding: 0, cursor: 'pointer', color: 'inherit', font: 'inherit', textAlign: 'start' };

/** A person, drawn by the app's kit: Mail's initials and colour for their address. */
export function Face({ person, size = 'md', presence = false, ring }) {
  return h(Avatar, { name: person.name, email: person.email, src: person.src, size, ring,
    presence: presence ? person.presence : undefined, presenceLabel: presence ? PRESENCE[person.presence] : undefined });
}

const PRESENCE = { online: 'Online', away: 'Away', busy: 'Do not disturb', offline: 'Offline' };

/** A menu row like Mail's folders: a blue edge on the open one. Unread rows are bold with a count. */
export function NavRow({ icon, lead, label, active, unread, count, onClick }) {
  const [over, setOver] = useState(false);
  return h('button', {
    type: 'button', onClick, 'aria-current': active ? 'page' : undefined, 'data-unread': unread || undefined, onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false),
    style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box', padding: '6px 12px', fontSize: 14,
      borderInlineStart: `2px solid ${active ? 'var(--color-primary)' : 'transparent'}`,
      color: active ? 'var(--color-primary)' : 'var(--color-foreground)', background: active ? mix('--color-primary', 12) : over ? mix('--color-muted', 60) : 'transparent',
      fontWeight: unread ? 600 : active ? 500 : 400 },
  },
  lead ?? h('span', { style: { display: 'flex', width: 20, justifyContent: 'center', color: active ? 'var(--color-primary)' : muted } }, h(Icon, { name: icon })),
  h('span', { style: { ...ellipsis, flex: 1 } }, label),
  count ? h('span', { style: { minWidth: 18, height: 18, padding: '0 5px', boxSizing: 'border-box', borderRadius: 9, background: 'var(--color-primary)', color: 'var(--color-primary-foreground)', fontSize: 11, fontWeight: 600, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' } }, count) : null);
}

export function Group({ label, children, action }) {
  const [open, setOpen] = useState(true);
  return h('div', null,
    h('div', { style: { display: 'flex', alignItems: 'center', padding: '12px 8px 2px 12px' } },
      h('button', { type: 'button', onClick: () => setOpen(!open), 'aria-expanded': open, style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 6, flex: 1, fontSize: 14, fontWeight: 600 } },
        h(Icon, { name: open ? 'chevron-down' : 'chevron-right', size: 'sm' }), label),
      action),
    open ? children : null);
}

/** A thin labelled rule: a day, or where the unread messages start. */
export function Rule({ children, tone }) {
  const color = tone === 'new' ? 'var(--color-primary)' : 'var(--color-border)';
  return h('div', { role: 'separator', style: { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 16px', fontSize: 12, fontWeight: 600, color: tone === 'new' ? color : muted } },
    h('span', { style: { flex: 1, height: 1, background: color } }), children, h('span', { style: { flex: 1, height: 1, background: color } }));
}
