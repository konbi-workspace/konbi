// Pieces of the Chat screen that the app's UI kit doesn't have: laid out and coloured
// like Drive's menu, with the theme's tokens only.
import { createElement as h, useState } from 'react';
import { Avatar, Icon } from '@plugin-host/ui';
import { tr } from '../lib/i18n.js';

export const mix = (token, percent) => `color-mix(in srgb, var(${token}) ${percent}%, transparent)`;
export const muted = 'var(--color-muted-foreground)';
const TAG_TOKENS = ['--color-chart-1', '--color-chart-2', '--color-chart-3', '--color-chart-4', '--color-chart-5', '--color-warning', '--color-info'];
/** A memo tag's own colour, the same from visit to visit. */
export function tagToken(name) {
  let sum = 0;
  for (const c of String(name).toLowerCase()) sum = (sum * 31 + c.codePointAt(0)) >>> 0;
  return TAG_TOKENS[sum % TAG_TOKENS.length];
}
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

const PRESENCE = { online: tr('Online'), away: tr('Away'), busy: tr('Do not disturb'), offline: tr('Offline') };
const DOT = { online: 'var(--color-success)', away: 'var(--color-warning)', busy: 'var(--color-destructive)', offline: 'var(--color-muted-foreground)' };

/** A presence choice's dot, in the colours of the faces' dots. */
export const Dot = ({ presence }) => h('span', { 'aria-hidden': true, style: { width: 10, height: 10, borderRadius: 5, flex: 'none', background: DOT[presence] } });

/** A custom status beside a name: the emoji, its words on pointing. */
export function StatusMark({ status }) {
  return status?.emoji ? h('span', { 'data-testid': 'status-mark', role: 'img', 'aria-label': status.text || status.emoji, title: status.text, style: { flex: 'none', fontSize: 13, fontWeight: 400 } }, status.emoji) : null;
}

function Count({ value, label, quiet }) {
  return h('span', { title: label, 'aria-label': `${value} ${label}`, 'data-count': quiet ? 'others' : 'important', style: { minWidth: 18, height: 18, padding: '0 5px', boxSizing: 'border-box', borderRadius: 9,
    background: quiet ? 'var(--color-muted)' : 'var(--color-primary)', color: quiet ? 'var(--color-muted-foreground)' : 'var(--color-primary-foreground)', fontSize: 11, fontWeight: 600, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' } }, value);
}

/**
 * A menu row like Mail's folders: a blue edge on the open one. Unread rows are bold.
 * `count`: notifications that ask for attention; `others`: the other unread ones.
 */
export function NavRow({ icon, lead, label, mark, active, unread, count, others, call, onClick }) {
  const [over, setOver] = useState(false);
  return h('button', {
    type: 'button', onClick, 'aria-current': active ? 'page' : undefined, 'data-unread': unread || undefined, onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false),
    style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box', padding: '6px 12px', fontSize: 14,
      borderInlineStart: `2px solid ${active ? 'var(--color-primary)' : 'transparent'}`,
      color: active ? 'var(--color-primary)' : 'var(--color-foreground)', background: active ? mix('--color-primary', 12) : over ? mix('--color-muted', 60) : 'transparent',
      fontWeight: unread ? 600 : active ? 500 : 400 },
  },
  lead ?? (icon ? h('span', { style: { display: 'flex', width: 20, justifyContent: 'center', color: active ? 'var(--color-primary)' : muted } }, h(Icon, { name: icon })) : null),
  h('span', { style: { display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 } }, h('span', { style: ellipsis }, label), mark),
  call ? h('span', { role: 'img', 'aria-label': tr('call in progress'), style: { display: 'flex', color: 'var(--color-success)' } }, h(Icon, { name: 'phone-call', size: 'sm' })) : null,
  count ? h(Count, { value: count, label: tr('need attention') }) : null,
  others ? h(Count, { value: others, label: 'unread', quiet: true }) : null);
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

/** What a room opens with: its sign, its name and what it is for. */
export function Welcome({ title, about, direct }) {
  return h('div', { 'data-testid': 'welcome', style: { ...pill, display: 'block', alignSelf: 'center', maxWidth: 420, margin: '24px auto 8px', padding: '20px 24px', textAlign: 'center' } },
    h('span', { style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 56, height: 56, borderRadius: 16, background: mix('--color-primary', 12), color: 'var(--color-primary)' } },
      h(Icon, { name: direct ? 'message-circle' : 'hash', size: 'lg' })),
    h('h2', { style: { margin: '12px 0 4px', fontSize: 22, fontWeight: 700 } }, direct ? title : tr('Welcome to #{0}', title)),
    about ? h('p', { style: { margin: 0, color: muted } }, about) : null,
    h('p', { style: { margin: '4px 0 0', color: muted, fontSize: 13 } }, direct ? tr('This is the start of your conversation.') : tr('This is the start of the room.')));
}

/** A small label in the middle of the conversation: a day, who joined. */
export const pill = { display: 'inline-block', padding: '3px 10px', borderRadius: 8, background: 'var(--color-background)', boxShadow: '0 1px 1px rgb(0 0 0 / 0.1)' };

/** A labelled rule: a day, or where the unread messages start. */
export function Rule({ children, tone }) {
  const fresh = tone === 'new';
  return h('div', { role: 'separator', style: { display: 'flex', justifyContent: 'center', padding: '8px 16px', fontSize: 12, fontWeight: 600, color: fresh ? 'var(--color-primary)' : muted } },
    h('span', { style: pill }, children));
}
