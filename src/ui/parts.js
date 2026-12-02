// Pieces shared by the views: the menu row and the header, as in the other apps.
import { createElement as h } from 'react';
import { Icon, Text } from '@plugin-host/ui';

export function NavRow({ icon, label, active, color, count, onClick }) {
  return h('button', {
    type: 'button', onClick, 'aria-current': active ? 'page' : undefined,
    style: { display: 'flex', alignItems: 'center', gap: 10, width: '100%', border: 0, cursor: 'pointer', textAlign: 'start', padding: '7px 14px', fontSize: 14, font: 'inherit',
      color: active ? 'var(--color-primary)' : 'var(--color-foreground)', background: active ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent', fontWeight: active ? 500 : 400 },
  },
    h('span', { style: { display: 'flex', width: 16, color: active ? 'var(--color-primary)' : color } }, h(Icon, { name: icon, size: 'md' })),
    h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label),
    count ? h('span', { style: { fontSize: 12, color: 'var(--color-muted-foreground)' } }, count) : null);
}

export function Header({ api, title, narrow, openMenu, children }) {
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 56, padding: '8px 16px', boxSizing: 'border-box', borderBottom: '1px solid var(--color-border)', flex: 'none', flexWrap: 'wrap' } },
    narrow ? h('button', { type: 'button', onClick: openMenu, 'aria-label': api.i18n.t('nav.menu'), style: { border: 0, background: 'none', fontSize: 20, cursor: 'pointer', color: 'inherit' } }, '☰') : null,
    h('h1', { style: { font: 'inherit', fontWeight: 600, fontSize: 16, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '60%' } }, title),
    h('div', { style: { flex: 1 } }),
    children);
}

export const Section = ({ title, children }) => h('section', { style: { padding: '14px 16px 4px' } },
  title ? h('div', { style: { fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.03em', color: 'var(--color-muted-foreground)', marginBottom: 8 } }, title) : null,
  children);

export const Note = ({ children }) => h('div', { style: { padding: '10px 16px' } }, h(Text, { tone: 'muted' }, children));
