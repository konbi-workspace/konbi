// Services: the keys of outside services the apps use (a film database for Events), entered here
// by the administrators. A key is kept on the server and never shown again (admin_services.py).
import { createElement as h, useState } from 'react';
import { Badge, Button, Card, Input, Text } from '@plugin-host/ui';
import { Loaded, useLoad } from './parts.js';
import { useAct, wrap } from './mail-server.js';

function One({ api, svc, service, after }) {
  const t = api.i18n.t;
  const [value, setValue] = useState('');
  const [busy, act] = useAct(api, after);
  return h(Card, { title: service.label },
    h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
        h(Badge, { tone: service.set ? 'success' : 'warning' }, service.set ? t('services.set') : t('services.notSet')),
        h(Text, { tone: 'muted' }, t(`services.help.${service.name}`))),
      h('form', { onSubmit: async (e) => { e.preventDefault(); if (await act(() => svc.setServiceKey(service.name, value.trim()), t('services.saved'))) setValue(''); }, style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
        h('div', { style: { flex: '1 1 260px' } }, h(Input, { type: 'password', autoComplete: 'off', value, 'aria-label': service.label, placeholder: service.set ? t('services.replace') : t('services.paste'), onChange: (e) => setValue(e.target.value) })),
        h(Button, { type: 'submit', disabled: busy || value.trim().length < 8 }, t('services.save')),
        service.set ? h(Button, { type: 'button', variant: 'secondary', disabled: busy, onClick: () => act(() => svc.removeServiceKey(service.name), t('services.removed')) }, t('services.remove')) : null)));
}

export function ServicesPage({ api, svc }) {
  const t = api.i18n.t;
  const state = useLoad(() => svc.services(), [svc]);
  return h(Loaded, { api, state }, (list) => h('div', { style: wrap },
    h(Text, { tone: 'muted' }, t('services.intro')),
    list.map((s) => h(One, { key: s.name, api, svc, service: s, after: state.reload }))));
}
