// A list in the conversation's place (SPEC 7.1): its header, a row of controls, the
// list. The header is a room's, so that nothing moves between them.
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h } from 'react';
import { ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { header } from './menu.js';
import { line, muted } from './parts.js';
import { tr } from '../lib/i18n.js';

export function Screen({ title, narrow, onMenu, actions, toolbar, footer, children }) {
  return h('section', { 'aria-label': title, style: { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' } },
    h(ShellBar, { on: narrow, title, lead: 'menu', onMenu, actions, bar: 'header', barProps: { style: { ...header, paddingInlineStart: narrow ? 8 : 16 } } },
      narrow ? h(ToolbarButton, { icon: 'menu-2', label: tr('Menu'), compact: true, onClick: onMenu }) : null,
      h('h1', { style: { margin: 0, fontSize: 16, fontWeight: 600 } }, title),
      h(ToolbarSpacer),
      actions),
    toolbar,
    h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } }, children),
    footer);
}

export const Toolbar = ({ children }) => h('div', { style: { flex: 'none', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: line } }, children);

/** A day's heading in a list. */
export const Day = ({ children }) => h('h2', { style: { margin: 0, padding: '14px 16px 6px', fontSize: 12, fontWeight: 600, color: muted, borderBottom: line } }, children);
