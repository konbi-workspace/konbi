// The one header of Users & groups (konbi's interface guide): the view's title, its search and its
// main button. On a phone the webmail's header takes the title, ☰ or back, and the button.
import { createContext, createElement as h, useContext } from 'react';
import { Button, SearchInput, ToolbarButton } from '@plugin-host/ui';
import { useShellHeader } from '../lib/shell-header.js';

/** {narrow, menu, menuLabel, backLabel}: what the page tells every header. */
export const BarContext = createContext({ narrow: false, menu: null, menuLabel: 'Menu', backLabel: 'Close' });

export function Bar({ title, search, action, back }) {
  const { narrow, menu, menuLabel, backLabel } = useContext(BarContext);
  const shell = useShellHeader(narrow ? { title, lead: back ? 'back' : 'menu', onBack: back, onMenu: menu,
    children: action ? h(ToolbarButton, { icon: action.icon, label: action.label, onClick: action.onClick }) : null } : null);
  const find = search ? h(SearchInput, search) : null;
  if (shell.merged) return find ? h('div', { style: { padding: '8px 12px', flex: 'none', display: 'grid' } }, find) : null;
  return h('div', { style: { flex: 'none', borderBottom: '1px solid var(--color-border)' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, height: 56, padding: '0 16px', boxSizing: 'border-box' } },
      back ? h(ToolbarButton, { icon: 'arrow-left', label: backLabel, compact: true, onClick: back }) : menu ? h(ToolbarButton, { icon: 'menu', label: menuLabel, compact: true, onClick: menu }) : null,
      h('h1', { style: { font: 'inherit', fontWeight: 600, fontSize: 16, margin: 0, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, title),
      find && !narrow ? h('div', { style: { width: 224 } }, find) : null,
      action ? (narrow ? h(ToolbarButton, { icon: action.icon, label: action.label, compact: true, onClick: action.onClick })
        : h(Button, { variant: 'primary', icon: action.icon, onClick: action.onClick }, action.label)) : null),
    find && narrow ? h('div', { style: { padding: '0 12px 8px', display: 'grid' } }, find) : null);
}

/** A detail's own heading, under the page's header on a wide screen. */
export const DetailTitle = ({ title, children }) => h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '16px 16px 0' } },
  h('h2', { style: { font: 'inherit', fontWeight: 600, fontSize: 18, margin: 0, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, title), children);
