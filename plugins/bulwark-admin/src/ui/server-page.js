// A server's page in Home > Administration (mail, files): its sections in the side menu, one
// header, and an address for each section (/apps/admin/<page>/<section>).
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Loading } from '@plugin-host/ui';
import { adminService } from '../lib/service.js';
import { Shell, useNarrow } from './shell.js';

/** sections: [{id, label, icon}]; views: {id: Component({api, svc, go})}. */
export function ServerPage({ api, title, sections, views, pageId, path, menuTick, headerPress }) {
  const t = api.i18n.t;
  const [svc, setSvc] = useState(undefined);
  const [local, setLocal] = useState('');
  const narrow = useNarrow();
  useEffect(() => { adminService(api).then(setSvc, () => setSvc(null)); }, []);
  if (svc === undefined) return h(Loading, { label: t('loading') });
  if (!svc) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'warning' }, t('unavailable')));
  const asked = path === undefined ? local : path;
  const view = views[asked] ? asked : sections[0].id;
  const go = (id) => { if (path === undefined) setLocal(id); else void api.ui.openPage(pageId, id === sections[0].id ? '' : id); };
  const View = views[view];
  return h(Shell, { t, name: title, value: view, open: go, scroll: true, menuTick, headerPress,
    title: sections.find((s) => s.id === view).label,
    groups: [{ items: sections.map((s, i) => ({ ...s, chart: (i % 5) + 1 })) }] },
  h(View, { key: view, api, svc, go, narrow }));
}
