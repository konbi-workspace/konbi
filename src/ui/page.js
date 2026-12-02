// The Admin app: a menu (People, Groups, Defaults, Journal) and the view.
import { createElement as h, useEffect, useState } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import { NavRow } from './parts.js';
import { PeopleView } from './people.js';
import { DefaultsView, GroupsView, JournalView } from './others.js';

const VIEWS = { people: PeopleView, groups: GroupsView, defaults: DefaultsView, journal: JournalView };
const ICONS = { people: 'users', groups: 'user-circle', defaults: 'settings', journal: 'clock' };
const COLORS = { people: '--color-chart-1', groups: '--color-chart-2', defaults: '--color-chart-3', journal: '--color-info' };

export function AdminPage({ api, path = '' }) {
  const t = api.i18n.t;
  const view = VIEWS[path.split('/')[0]] ? path.split('/')[0] : 'people';
  const [narrow, setNarrow] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const f = () => setNarrow(window.innerWidth < 760);
    f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f);
  }, []);
  useEffect(() => { setMenu(false); }, [path]);
  const go = (to) => void api.ui.openPage('admin', to);
  const side = h('nav', { 'aria-label': t('page.title'),
    style: { width: 232, flex: '0 0 232px', display: 'flex', flexDirection: 'column', borderInlineEnd: '1px solid var(--color-border)', background: 'var(--color-secondary, var(--color-background))', height: '100%', ...(narrow ? { position: 'fixed', inset: 0, zIndex: 40, width: '100%' } : {}) } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, height: 56, padding: '0 12px 0 14px', borderBottom: '1px solid var(--color-border)', fontWeight: 600, fontSize: 15 } },
      h('span', { style: { flex: 1 } }, t('page.title')),
      narrow ? h(ToolbarButton, { icon: 'x', label: t('nav.close'), compact: true, onClick: () => setMenu(false) }) : null),
    h('div', { style: { flex: 1, overflowY: 'auto', padding: '6px 0' } },
      Object.keys(VIEWS).map((id) => h(NavRow, { key: id, icon: ICONS[id], color: `color-mix(in srgb, var(${COLORS[id]}) 80%, transparent)`, label: t(`nav.${id}`), active: view === id, onClick: () => go(id) }))));
  const View = VIEWS[view];
  return h('div', { style: { display: 'flex', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)' } },
    !narrow || menu ? side : null,
    h('main', { style: { flex: 1, minWidth: 0, height: '100%', overflowY: view === 'people' ? 'hidden' : 'auto' } }, h(View, { api, narrow, openMenu: () => setMenu(true) })));
}
