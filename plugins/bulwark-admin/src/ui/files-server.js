// Home > Administration > File server: who is connected, each person's space, the shared and
// network folders, the watched addresses (admin_files.py in the stack talks to SFTPGo).
import { createElement as h, useState } from 'react';
import { Badge, Button, EmptyState, ListRow, Table, Text } from '@plugin-host/ui';
import { adminConsoles } from '../lib/admin.js';
import { protocolText, size, testText } from '../lib/files.js';
import { when } from '../lib/mail.js';
import { Loaded, useLoad } from './parts.js';
import { ServerPage } from './server-page.js';
import { useAct, wrap } from './mail-server.js';

export const SECTIONS = ['connections', 'space', 'network', 'shared', 'blocked'];
const ICONS = { connections: 'plug', space: 'hard-drive', network: 'server', shared: 'folders', blocked: 'ban' };

function Connections({ api, svc }) {
  const t = api.i18n.t; const loc = api.i18n.getLocale?.();
  const state = useLoad(() => svc.connections(), [svc]);
  const [busy, act] = useAct(api, state.reload);
  const console_ = adminConsoles().find((c) => c.id === 'sftpgo');
  return h(Loaded, { api, state }, (list) => h('div', { style: wrap },
    h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } },
      h(Text, { tone: 'muted' }, t('files.connections.intro')),
      h(Button, { variant: 'secondary', size: 'sm', disabled: state.busy, onClick: state.reload }, t('files.refresh'))),
    list.length === 0 ? h(EmptyState, { icon: 'plug', title: t('files.connections.empty') })
      : h('div', { role: 'list' }, list.map((c) => h(ListRow, { key: c.id, icon: 'user', title: c.user,
        subtitle: [protocolText(t, c.protocol),
          t('files.connections.since', { when: when(loc, c.since, true) }),
          ...c.transfers.map((x) => t(x.kind === 'upload' ? 'files.connections.up' : 'files.connections.down', { path: x.path }))].join(' · '),
        actions: h(Button, { variant: 'secondary', size: 'sm', disabled: busy, onClick: () => act(() => svc.disconnect(c.id), t('files.connections.cut')) }, t('files.connections.disconnect')) }))),
    console_ ? h(Text, { tone: 'muted' }, t('files.console'), ' ', h('a', { href: console_.url, target: '_blank', rel: 'noopener noreferrer', style: { color: 'var(--color-primary)' } }, t('mail.overview.consoleLink'))) : null));
}

function Space({ api, svc }) {
  const t = api.i18n.t; const loc = api.i18n.getLocale?.();
  const state = useLoad(() => svc.space(), [svc]);
  return h(Loaded, { api, state }, (list) => h('div', { style: wrap },
    h(Text, { tone: 'muted' }, t('files.space.intro')),
    h(Table, { label: t('files.section.space'), columns: [
      { key: 'user', label: t('files.space.person') },
      { key: 'used', label: t('files.space.used'), align: 'end' },
      { key: 'limit', label: t('files.space.limit'), align: 'end', hideNarrow: true },
      { key: 'last', label: t('files.space.last'), hideNarrow: true }],
    rows: list.map((u) => ({ key: u.user, user: u.enabled ? u.user : h('span', null, u.user, ' ', h(Badge, { tone: 'warning' }, t('files.space.off'))),
      used: size(loc, u.used), limit: u.limit ? size(loc, u.limit) : t('files.space.noLimit'), last: u.last ? when(loc, u.last) : '—' })) })));
}

function Network({ api, svc }) {
  const t = api.i18n.t;
  const state = useLoad(() => svc.folders(), [svc]);
  const [tests, setTests] = useState({});
  const run = async (name) => {
    setTests((x) => ({ ...x, [name]: { busy: true } }));
    try { const r = await svc.testFolder(name); setTests((x) => ({ ...x, [name]: r })); }
    catch { setTests((x) => ({ ...x, [name]: { ok: false, why: 'error' } })); }
  };
  return h(Loaded, { api, state }, ({ network }) => h('div', { style: wrap },
    h(Text, { tone: 'muted' }, t('files.network.intro')),
    network.length === 0 ? h(EmptyState, { icon: 'server', title: t('files.network.empty') })
      : h('div', { role: 'list' }, network.map((f) => {
        const r = tests[f.name];
        const verdict = r && !r.busy ? h(Badge, { tone: r.ok ? 'success' : 'warning' }, testText(t, r)) : null;
        return h(ListRow, { key: f.name, icon: 'server', title: f.title || f.description || f.name,
          subtitle: [f.endpoint, t('files.network.of', { people: f.users.join(', ') || '—' })].join(' · '),
          actions: h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' } },
            verdict, h(Button, { variant: 'secondary', size: 'sm', disabled: !!r?.busy, onClick: () => run(f.name) }, t('files.network.test'))) });
      }))));
}

function Shared({ api, svc }) {
  const t = api.i18n.t;
  const state = useLoad(() => svc.folders(), [svc]);
  return h(Loaded, { api, state }, ({ shared }) => h('div', { style: wrap },
    h(Text, { tone: 'muted' }, t('files.shared.intro')),
    shared.length === 0 ? h(EmptyState, { icon: 'folders', title: t('files.shared.empty') })
      : h('div', { role: 'list' }, shared.map((f) => h(ListRow, { key: f.name, icon: 'folder', title: f.title || f.description || f.name,
        subtitle: t('files.shared.people', { count: f.users.length, people: f.users.join(', ') }) })))));
}

function Blocked({ api, svc }) {
  const t = api.i18n.t; const loc = api.i18n.getLocale?.();
  const state = useLoad(() => svc.filesBlocked(), [svc]);
  const [busy, act] = useAct(api, state.reload);
  return h(Loaded, { api, state }, (list) => h('div', { style: wrap },
    h(Text, { tone: 'muted' }, t('files.blocked.intro')),
    list.length === 0 ? h(EmptyState, { icon: 'ban', title: t('files.blocked.empty') })
      : h('div', { role: 'list' }, list.map((b) => h(ListRow, { key: b.id, icon: 'ban', title: b.ip,
        subtitle: b.until ? t('files.blocked.until', { date: when(loc, b.until, true) }) : t('files.blocked.watched', { score: b.score }),
        actions: h(Button, { variant: 'secondary', size: 'sm', disabled: busy, onClick: () => act(() => svc.filesUnblock(b.id), t('files.blocked.cleared')) }, t('files.blocked.clear')) })))));
}

export const VIEWS = { connections: Connections, space: Space, network: Network, shared: Shared, blocked: Blocked };

export function FilesServerPage({ api }) {
  const t = api.i18n.t;
  return h(ServerPage, { api, title: t('files.title'), sections: SECTIONS.map((id) => ({ id, label: t(`files.section.${id}`), icon: ICONS[id] })), views: VIEWS });
}
