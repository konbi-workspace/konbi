// The frame of an Administration page (konbi's interface guide): the side menu (a drawer on a
// phone), one header, and the view.
import { createElement as h, useEffect, useState } from 'react';
import { Icon } from '@plugin-host/ui';
import { useShellEvents } from '../lib/shell-header.js';
import { Bar, BarContext } from './bar.js';

export function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const f = () => setNarrow(window.innerWidth < 760);
    f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f);
  }, []);
  return narrow;
}

// Level 1: a bold title without icon; level 2: entries with a coloured icon.
function Menu({ name, groups, value, open, touch }) {
  return h('nav', { 'aria-label': name, style: { width: 232, flex: 'none', height: '100%', overflowY: 'auto', boxSizing: 'border-box', background: 'var(--color-secondary)', borderInlineEnd: '1px solid var(--color-border)' } },
    h('div', { style: { display: 'flex', alignItems: 'center', height: 56, padding: '0 16px', boxSizing: 'border-box', borderBottom: '1px solid var(--color-border)', fontWeight: 600, fontSize: 16 } }, name),
    groups.map((group, i) => h('div', { key: i, style: { padding: '8px 8px 0' } },
      group.title ? h('div', { style: { padding: '8px 8px 4px', fontSize: 14, fontWeight: 600 } }, group.title) : null,
      group.items.map((x) => h('button', { key: x.id, type: 'button', 'aria-current': value === x.id ? 'page' : undefined, onClick: () => open(x.id),
        style: { display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: touch ? 44 : 36, padding: '0 8px', border: 0, borderRadius: 6, cursor: 'pointer', font: 'inherit', fontSize: 14, textAlign: 'start', color: 'inherit', background: value === x.id ? 'var(--color-accent)' : 'transparent' } },
        h('span', { style: { display: 'flex', color: `var(--color-chart-${x.chart})` } }, h(Icon, { name: x.icon })), x.label)))));
}

/** title: the header's, or null when the view draws its own `Bar`. */
export function Shell({ t, name, groups, value, open, title, scroll, menuTick, headerPress, children }) {
  const narrow = useNarrow();
  const [menu, setMenu] = useState(false);
  useShellEvents(headerPress, menuTick);
  const go = (id) => { setMenu(false); open(id); };
  const bar = { narrow, menu: narrow ? () => setMenu(true) : null, menuLabel: t('nav.menu'), backLabel: t('nav.close') };
  return h(BarContext.Provider, { value: bar },
    h('div', { style: { display: 'flex', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)', position: 'relative' } },
      narrow ? null : h(Menu, { name, groups, value, open: go }),
      narrow && menu ? h('div', { style: { position: 'absolute', inset: 0, zIndex: 20, display: 'flex' } },
        h(Menu, { name, groups, value, open: go, touch: true }),
        h('button', { type: 'button', 'aria-label': t('nav.close'), onClick: () => setMenu(false), style: { flex: 1, border: 0, background: 'rgb(0 0 0 / .35)' } })) : null,
      h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 } },
        title ? h(Bar, { title }) : null,
        h('div', { style: { flex: 1, minHeight: 0, overflowY: scroll ? 'auto' : 'hidden' } }, children))));
}
