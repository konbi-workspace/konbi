// Settings > Users & groups > Apps: turn an app on or off for the whole team (admin_apps.py in the stack).
import { createElement as h } from 'react';
import { Badge, Icon, ListRow, Switch, Text } from '@plugin-host/ui';
import { Loaded, useLoad } from './parts.js';
import { useAct } from './mail-server.js';

export function AppsView({ api, svc }) {
  const t = api.i18n.t;
  const state = useLoad(() => svc.apps(), [svc]);
  const [busy, act] = useAct(api, state.reload);
  return h(Loaded, { api, state }, (list) => h('div', { style: { height: '100%', overflowY: 'auto', padding: '12px 0' } },
    h('div', { style: { padding: '0 16px 8px' } }, h(Text, { tone: 'muted' }, t('apps.intro'))),
    h('div', { role: 'list' }, list.map((a) => h(ListRow, { key: a.id, icon: h(Icon, { name: 'layout-grid' }), title: a.name,
      subtitle: a.locked ? t('apps.locked') : a.version,
      actions: a.locked ? h(Badge, { tone: 'neutral' }, t('apps.always'))
        : h(Switch, { checked: a.enabled, disabled: busy, label: t('apps.switch', { name: a.name }),
          onChange: (enabled) => act(() => svc.setApp(a.id, enabled), t(enabled ? 'apps.on' : 'apps.off', { name: a.name })) }) })))));
}
