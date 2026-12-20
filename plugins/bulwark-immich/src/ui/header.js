// The header of each Photos view.
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h } from 'react';
import { Text } from '@plugin-host/ui';
import { openRoute } from '../lib/routes.js';

/** The header of a view: title, a count, buttons; the menu button on phones (where the
 *  webmail's header takes its place: lib/shell-header.js). */
export function Header({ api, title, sub, narrow, openMenu, children }) {
  return h(ShellBar, { on: narrow, title, note: sub || '', lead: 'menu', onMenu: openMenu, actions: children, bar: 'div', barProps: { style: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 56, padding: '0 16px', borderBottom: '1px solid var(--color-border)', flex: 'none', flexWrap: 'wrap' } } },
    narrow ? h('button', { type: 'button', onClick: openMenu, 'aria-label': api.i18n.t('nav.menu'), style: { border: 0, background: 'none', fontSize: 20, cursor: 'pointer', color: 'inherit' } }, '☰') : null,
    h('h1', { style: { font: 'inherit', fontWeight: 600, fontSize: 16, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '50%' }, 'data-testid': 'view-title' }, title),
    sub ? h(Text, { tone: 'muted', size: 'sm' }, sub) : null,
    h('div', { style: { flex: 1 } }),
    h(SearchBox, { api }),
    children);

/** Search by what the pictures show ("beach"): Enter opens the results. */
function SearchBox({ api }) {
  const t = api.i18n.t;
  return h('form', { onSubmit: (e) => { e.preventDefault(); const q = new FormData(e.currentTarget).get('q')?.toString().trim(); if (q) void openRoute(api, 'search', q); }, style: { display: 'flex', flex: '0 1 220px', minWidth: 120 } },
    h('input', { name: 'q', type: 'search', placeholder: t('search.placeholder'), 'aria-label': t('search.placeholder'), 'data-testid': 'photos-search',
      style: { width: '100%', boxSizing: 'border-box', background: 'var(--color-background)', color: 'var(--color-foreground)', border: '1px solid var(--color-border)', borderRadius: 6, padding: '5px 10px', font: 'inherit', fontSize: 13 } }));
}
}
