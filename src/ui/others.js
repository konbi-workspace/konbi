// Groups, Defaults and Journal.
import { createElement as h, useState } from 'react';
import { Badge, Button, EmptyState, Field, Input, ListRow, SearchInput, Segmented, Stack } from '@plugin-host/ui';
import { errorText } from '../lib/service.js';
import { GroupChecks } from './people.js';
import { Loaded, Note, Section, useLoad } from './parts.js';

export function GroupsView({ api, svc }) {
  const t = api.i18n.t;
  const state = useLoad(() => svc.groups(), [svc]);
  return h(Loaded, { api, state }, (groups) => h('div', null,
    groups.length ? null : h(Note, null, t('groups.empty')),
    groups.map((g) => h(ListRow, { key: g.id, title: g.name, icon: 'users', subtitle: [t('groups.members', { count: g.members }), g.mail || null].filter(Boolean).join(' · '), actions: g.system ? h(Badge, null, t('groups.system')) : null }))));
}

export function DefaultsView({ api, svc }) {
  const t = api.i18n.t;
  const state = useLoad(() => svc.defaults(), [svc]);
  const groupsState = useLoad(() => svc.groups(), [svc]);
  const [edit, setEdit] = useState(null);
  return h(Loaded, { api, state }, (d) => {
    const v = edit || d;
    const names = (groupsState.data || []).filter((g) => !g.system && g.name !== 'lldap_admin').map((g) => g.name);
    const save = async () => { try { await svc.setDefaults(v); setEdit(null); await state.reload(); api.toast.success(t('defaults.saved')); } catch (e) { api.toast.error(errorText(t, e)); } };
    return h('div', { style: { maxWidth: 560 } },
      h(Section, { title: t('defaults.groups') }, h(GroupChecks, { api, value: v.groups, onChange: (groups) => setEdit({ ...v, groups }), groups: names.length ? names : ['mail', 'files', 'konbi'] })),
      h(Section, { title: t('defaults.quotas') }, h(Stack, null, ['mail', 'drive', 'photos'].map((k) => h(Field, { key: k, label: `${t(`stor.${k}`)} (GB)` }, h(Input, { type: 'number', min: 0, value: String(v.quota[k]), onChange: (e) => setEdit({ ...v, quota: { ...v.quota, [k]: Number(e.target.value) || 0 } }) }))))),
      h(Section, { title: t('defaults.invitation') }, h(Field, { label: t('defaults.days') }, h(Input, { type: 'number', min: 1, max: 30, value: String(v.inviteDays), onChange: (e) => setEdit({ ...v, inviteDays: Number(e.target.value) || 1 }) }))),
      h(Section, null, h(Button, { variant: 'primary', disabled: !edit, onClick: save }, t('access.save'))));
  });
}

const KIND_ICON = { invite: 'user-plus', account: 'user', access: 'key', storage: 'server', disable: 'lock', delete: 'trash', failure: 'alert-triangle' };
const KIND_TONE = { invite: 'info', account: 'neutral', access: 'neutral', storage: 'neutral', disable: 'warning', delete: 'danger', failure: 'danger' };
const KINDS = ['all', 'invite', 'account', 'access', 'storage', 'disable', 'delete', 'failure'];

export function JournalView({ api, svc }) {
  const t = api.i18n.t;
  const state = useLoad(() => svc.journal(), [svc]);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  return h(Loaded, { api, state }, (entries) => {
    const shown = entries.filter((e) => (kind === 'all' || e.kind === kind) && `${e.target} ${e.text} ${e.who}`.toLowerCase().includes(q.toLowerCase()));
    const days = [...new Set(shown.map((e) => e.at.slice(0, 10)))];
    return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
      h('div', { style: { padding: '12px 16px 8px', display: 'flex', flexDirection: 'column', gap: 10, borderBottom: '1px solid var(--color-border)' } },
        h(SearchInput, { value: q, onChange: setQ, placeholder: t('journal.search'), label: t('journal.search') }),
        h(Segmented, { label: t('journal.kind'), value: kind, onChange: setKind, options: KINDS.map((k) => ({ value: k, label: t(`journal.kind.${k}`) })) })),
      h('div', { style: { flex: 1, overflowY: 'auto' } },
        shown.length === 0 ? h(EmptyState, { icon: 'clock', title: t('journal.empty'), description: t('journal.emptyHint'), compact: true })
          : days.map((day) => h('div', { key: day },
            h('div', { style: { padding: '14px 16px 4px', fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.03em', color: 'var(--color-muted-foreground)' } }, day),
            shown.filter((e) => e.at.startsWith(day)).map((e, i) => h(ListRow, { key: i, icon: KIND_ICON[e.kind] || 'clock',
              title: h('span', null, h('strong', { style: { fontWeight: 600 } }, e.target), ' ', e.text),
              subtitle: `${e.at.slice(11)} · ${e.who}`,
              actions: h(Badge, { tone: KIND_TONE[e.kind] || 'neutral' }, t(`journal.kind.${e.kind}`) !== `journal.kind.${e.kind}` ? t(`journal.kind.${e.kind}`) : e.kind) }))))),
      h('div', { style: { padding: '8px 16px', borderTop: '1px solid var(--color-border)', fontSize: 12, color: 'var(--color-muted-foreground)' } }, t('journal.note')));
  });
}
