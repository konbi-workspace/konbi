// The header of each Photos view.
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h } from 'react';
import { Text } from '@plugin-host/ui';

/** The header of a view: title, a count, buttons; the menu button on phones (where the
 *  webmail's header takes its place: lib/shell-header.js). */
export function Header({ api, title, sub, narrow, openMenu, children }) {
  return h(ShellBar, { on: narrow, title, note: sub || '', lead: 'menu', onMenu: openMenu, actions: children, bar: 'div', barProps: { style: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 56, padding: '0 16px', borderBottom: '1px solid var(--color-border)', flex: 'none', flexWrap: 'wrap' } } },
    narrow ? h('button', { type: 'button', onClick: openMenu, 'aria-label': api.i18n.t('nav.menu'), style: { border: 0, background: 'none', fontSize: 20, cursor: 'pointer', color: 'inherit' } }, '☰') : null,
    h('h1', { style: { font: 'inherit', fontWeight: 600, fontSize: 16, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '50%' }, 'data-testid': 'view-title' }, title),
    sub ? h(Text, { tone: 'muted', size: 'sm' }, sub) : null,
    h('div', { style: { flex: 1 } }),
    children);
}
