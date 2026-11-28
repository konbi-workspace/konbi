// Pieces of the Chat screen that the app's UI kit doesn't have: laid out and coloured
// like Drive's menu and Mail's avatars, with the theme's tokens only.
import { createElement as h, useState } from 'react';
import { Icon } from '@plugin-host/ui';

export const mix = (token, percent) => `color-mix(in srgb, var(${token}) ${percent}%, transparent)`;
export const muted = 'var(--color-muted-foreground)';
export const line = '1px solid var(--color-border)';
const ellipsis = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };
export const plainButton = { border: 0, background: 'none', padding: 0, cursor: 'pointer', color: 'inherit', font: 'inherit', textAlign: 'start' };

// Mail's avatar colours and initials (konbi-bulwark lib/account-utils.ts, components/ui/avatar.tsx),
// so a person looks the same in Chat as in Mail. To become a kit component (SPEC K6).
const COLORS = ['#2563eb', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#d97706', '#65a30d', '#16a34a', '#0d9488', '#0891b2', '#6366f1', '#9333ea'];
export function avatarColor(email) {
  let hash = 0;
  for (let i = 0; i < email.length; i++) hash = ((hash << 5) - hash + email.charCodeAt(i)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length];
}
export function initials(name) {
  const words = name.split(/\s+/).filter(Boolean);
  return (words.length > 1 ? `${[...words[0]][0]}${[...words.at(-1)][0]}` : [...(words[0] ?? '?')].slice(0, 2).join('')).toUpperCase();
}

const PRESENCE = { online: 'var(--color-success)', away: 'var(--color-warning)', offline: 'var(--color-muted-foreground)' };

export function Avatar({ person, size = 32, presence = false, ring = 'var(--color-background)' }) {
  return h('span', { style: { position: 'relative', display: 'inline-flex', flex: 'none' } },
    h('span', { 'aria-hidden': true, style: { width: size, height: size, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      background: avatarColor(person.email), color: '#fff', fontWeight: 600, fontSize: Math.round(size * 0.375) } }, initials(person.name)),
    presence && person.presence ? h('span', { title: person.presence, style: { position: 'absolute', insetInlineEnd: -1, bottom: -1, width: Math.max(8, size * 0.3), height: Math.max(8, size * 0.3),
      borderRadius: '50%', background: PRESENCE[person.presence], border: `2px solid ${ring}`, boxSizing: 'border-box' } }) : null);
}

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
