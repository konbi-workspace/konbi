// The Admin page in Settings: tabs (People, Groups, Defaults, Journal) and the view.
import { createElement as h, useEffect, useState } from 'react';
import { Tabs } from '@plugin-host/ui';
import { PeopleView } from './people.js';
import { DefaultsView, GroupsView, JournalView } from './others.js';

const VIEWS = { people: PeopleView, groups: GroupsView, defaults: DefaultsView, journal: JournalView };

export function AdminPage({ api }) {
  const t = api.i18n.t;
  const [view, setView] = useState('people');
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const f = () => setNarrow(window.innerWidth < 760);
    f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f);
  }, []);
  const View = VIEWS[view];
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: 680, background: 'var(--color-background)', color: 'var(--color-foreground)' } },
    h(Tabs, { label: t('page.title'), value: view, onChange: setView, tabs: Object.keys(VIEWS).map((id) => ({ id, label: t(`nav.${id}`) })) }),
    h('div', { style: { flex: 1, minHeight: 0, overflowY: view === 'people' ? 'hidden' : 'auto' } }, h(View, { key: view, api, narrow })));
}
