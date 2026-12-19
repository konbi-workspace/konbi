// Users & groups: the side menu (konbi's interface guide) and the view. Opened from Home, each view
// and each person or group has its own address (/apps/admin/users/...), so Back works; in Settings,
// which gives no address, the place is kept here.
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Loading } from '@plugin-host/ui';
import { withCredits } from './credits.js';
import { adminService } from '../lib/service.js';
import { Shell, useNarrow } from './shell.js';
import { PeopleView } from './people.js';
import { DefaultsView, JournalView } from './others.js';
import { GroupsView } from './groups.js';
import { AppsView } from './apps.js';

const VIEWS = { people: PeopleView, groups: GroupsView, defaults: withCredits(DefaultsView), apps: AppsView, journal: JournalView };
const MENU = [
  { items: [['people', 'user', 1], ['groups', 'users', 2]] },
  { title: 'nav.settings', items: [['defaults', 'settings', 3], ['apps', 'layout-grid', 4], ['journal', 'clipboard-list', 5]] },
];

/** `people/ada` -> {view: 'people', sel: 'ada'}; '' -> the people. */
export function place(path) {
  const [first = '', sel = null] = String(path || '').split('/');
  return { view: VIEWS[first] ? first : 'people', sel };
}

export function AdminPage({ api, path, menuTick, headerPress }) {
  const t = api.i18n.t;
  const [svc, setSvc] = useState(undefined);
  const [local, setLocal] = useState('');
  useEffect(() => { adminService(api).then(setSvc, () => setSvc(null)); }, []);
  const narrow = useNarrow();
  const { view, sel } = place(path === undefined ? local : path);
  const go = (to) => { if (path === undefined) setLocal(to); else void api.ui.openPage('users', to); };
  const open = (id) => go(id === 'people' ? '' : id);
  if (svc === undefined) return h(Loading, { label: t('loading') });
  if (!svc) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'warning' }, t('unavailable')));
  const View = VIEWS[view];
  const groups = MENU.map((g) => ({ title: g.title ? t(g.title) : null, items: g.items.map(([id, icon, chart]) => ({ id, icon, chart, label: t(`nav.${id}`) })) }));
  // The list views draw their own header, with search and button.
  const own = view === 'people' || view === 'groups';
  return h(Shell, { t, name: t('tile.users'), groups, value: view, open, menuTick, headerPress, scroll: view === 'defaults', title: own ? null : t(`nav.${view}`) },
    h(View, { key: view, api, svc, narrow, sel, go: (to) => go(to === null ? (view === 'people' ? '' : view) : `${view}/${to}`) }));
}
