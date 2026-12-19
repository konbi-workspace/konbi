// Users & groups: the side menu (konbi's interface guide) and the view. Opened from Home, each view
// and each person or group has its own address (/apps/admin/users/...), so Back works; in Settings,
// which gives no address, the place is kept here.
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Icon, Loading } from '@plugin-host/ui';
import { withCredits } from './credits.js';
import { adminService } from '../lib/service.js';
import { useShellEvents } from '../lib/shell-header.js';
import { Bar, BarContext } from './bar.js';
import { PeopleView } from './people.js';
import { DefaultsView, JournalView } from './others.js';
import { GroupsView } from './groups.js';
import { AppsView } from './apps.js';

const VIEWS = { people: PeopleView, groups: GroupsView, defaults: withCredits(DefaultsView), apps: AppsView, journal: JournalView };
// Level 1: a bold title without icon; level 2: entries with a coloured icon.
const MENU = [
  { items: [['people', 'user', 1], ['groups', 'users', 2]] },
  { title: 'nav.settings', items: [['defaults', 'settings', 3], ['apps', 'layout-grid', 4], ['journal', 'clipboard-list', 5]] },
];

/** `people/ada` -> {view: 'people', sel: 'ada'}; '' -> the people. */
export function place(path) {
  const [first = '', sel = null] = String(path || '').split('/');
  return { view: VIEWS[first] ? first : 'people', sel };
}

function Menu({ t, view, open, touch }) {
  return h('nav', { 'aria-label': t('page.title'), style: { width: 232, flex: 'none', height: '100%', overflowY: 'auto', boxSizing: 'border-box', background: 'var(--color-secondary)', borderInlineEnd: '1px solid var(--color-border)' } },
    h('div', { style: { display: 'flex', alignItems: 'center', height: 56, padding: '0 16px', boxSizing: 'border-box', borderBottom: '1px solid var(--color-border)', fontWeight: 600, fontSize: 16 } }, t('tile.users')),
    MENU.map((group, i) => h('div', { key: i, style: { padding: '8px 8px 0' } },
      group.title ? h('div', { style: { padding: '8px 8px 4px', fontSize: 14, fontWeight: 600 } }, t(group.title)) : null,
      group.items.map(([id, icon, chart]) => h('button', { key: id, type: 'button', 'aria-current': view === id ? 'page' : undefined, onClick: () => open(id),
        style: { display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: touch ? 44 : 36, padding: '0 8px', border: 0, borderRadius: 6, cursor: 'pointer', font: 'inherit', fontSize: 14, textAlign: 'start', color: 'inherit', background: view === id ? 'var(--color-accent)' : 'transparent' } },
        h('span', { style: { display: 'flex', color: `var(--color-chart-${chart})` } }, h(Icon, { name: icon })), t(`nav.${id}`))))));
}

export function AdminPage({ api, path, menuTick, headerPress }) {
  const t = api.i18n.t;
  const [svc, setSvc] = useState(undefined);
  const [local, setLocal] = useState('');
  const [narrow, setNarrow] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => { adminService(api).then(setSvc, () => setSvc(null)); }, []);
  useEffect(() => {
    const f = () => setNarrow(window.innerWidth < 760);
    f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f);
  }, []);
  useShellEvents(headerPress, menuTick);
  const { view, sel } = place(path === undefined ? local : path);
  const go = (to) => { if (path === undefined) setLocal(to); else void api.ui.openPage('users', to); };
  const open = (id) => { setMenu(false); go(id === 'people' ? '' : id); };
  if (svc === undefined) return h(Loading, { label: t('loading') });
  if (!svc) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'warning' }, t('unavailable')));
  const View = VIEWS[view];
  const bar = { narrow, menu: narrow ? () => setMenu(true) : null, menuLabel: t('nav.menu'), backLabel: t('nav.close') };
  // Three views have no header of their own; the list views draw theirs, with search and button.
  const own = view === 'people' || view === 'groups';
  return h(BarContext.Provider, { value: bar },
    h('div', { style: { display: 'flex', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)', position: 'relative' } },
      narrow ? null : h(Menu, { t, view, open }),
      narrow && menu ? h('div', { style: { position: 'absolute', inset: 0, zIndex: 20, display: 'flex' } },
        h(Menu, { t, view, open, touch: true }),
        h('button', { type: 'button', 'aria-label': t('nav.close'), onClick: () => setMenu(false), style: { flex: 1, border: 0, background: 'rgb(0 0 0 / .35)' } })) : null,
      h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 } },
        own ? null : h(Bar, { title: t(`nav.${view}`) }),
        h('div', { style: { flex: 1, minHeight: 0, overflowY: view === 'defaults' ? 'auto' : 'hidden' } },
          h(View, { key: view, api, svc, narrow, sel, go: (to) => go(to === null ? (view === 'people' ? '' : view) : `${view}/${to}`) })))));
}
