// Home > Administration > Users & groups (was in Settings until 0.13.0): tabs (People, Groups,
// Defaults, Journal) and the view. The credits sit at the foot of Defaults.
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Loading, Tabs } from '@plugin-host/ui';
import { withCredits } from './credits.js';
import { Header } from './parts.js';
import { adminService } from '../lib/service.js';
import { PeopleView } from './people.js';
import { DefaultsView, JournalView } from './others.js';
import { GroupsView } from './groups.js';
import { AppsView } from './apps.js';

const VIEWS = { people: PeopleView, groups: GroupsView, defaults: withCredits(DefaultsView), apps: AppsView, journal: JournalView };

export function AdminPage({ api }) {
  const t = api.i18n.t;
  const [svc, setSvc] = useState(undefined);
  const [view, setView] = useState('people');
  const [narrow, setNarrow] = useState(false);
  useEffect(() => { adminService(api).then(setSvc, () => setSvc(null)); }, []);
  useEffect(() => {
    const f = () => setNarrow(window.innerWidth < 760);
    f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f);
  }, []);
  if (svc === undefined) return h(Loading, { label: t('loading') });
  if (!svc) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'warning' }, t('unavailable')));
  const View = VIEWS[view];
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)' } },
    h(Header, { title: t('page.title') }),
    h(Tabs, { label: t('page.title'), value: view, onChange: setView, tabs: Object.keys(VIEWS).map((id) => ({ id, label: t(`nav.${id}`) })) }),
    h('div', { style: { flex: 1, minHeight: 0, overflowY: view === 'defaults' ? 'auto' : 'hidden' } }, h(View, { key: view, api, svc, narrow })));
}
