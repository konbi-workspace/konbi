// Groups, Defaults and Journal (sample data).
import { createElement as h, useState } from 'react';
import { Badge, Button, EmptyState, Field, Input, ListRow, SearchInput, Segmented, Stack, ToolbarButton } from '@plugin-host/ui';
import { GROUP_LIST, JOURNAL } from '../lib/mock.js';
import { GroupChecks } from './people.js';
import { Header, Note, Section } from './parts.js';

export function GroupsView({ api, narrow, openMenu }) {
  const t = api.i18n.t;
  return h('div', null,
    h(Header, { api, title: t('nav.groups'), narrow, openMenu }, h(ToolbarButton, { icon: 'plus', label: t('groups.new'), onClick: () => {} })),
    h(Note, null, t('mock')),
    GROUP_LIST.map((g) => h(ListRow, { key: g.id, title: g.id, icon: 'users', subtitle: [t('groups.members', { count: g.members }), g.folder ? `${t('groups.folder')} ${g.folder}` : null, g.album ? `${t('groups.album')} ${g.album}` : null].filter(Boolean).join(' · ') })));
}

export function DefaultsView({ api, narrow, openMenu }) {
  const t = api.i18n.t;
  const [groups, setGroups] = useState(['mail', 'files', 'konbi']);
  const [q, setQ] = useState({ mail: 2, drive: 5, photos: 5, days: 7 });
  return h('div', null,
    h(Header, { api, title: t('nav.defaults'), narrow, openMenu }),
    h(Note, null, t('mock')),
    h('div', { style: { maxWidth: 560 } },
      h(Section, { title: t('defaults.groups') }, h(GroupChecks, { api, value: groups, onChange: setGroups })),
      h(Section, { title: t('defaults.quotas') }, h(Stack, null, ['mail', 'drive', 'photos'].map((k) => h(Field, { key: k, label: `${t(`stor.${k}`)} (GB)` }, h(Input, { type: 'number', value: String(q[k]), onChange: (e) => setQ({ ...q, [k]: Number(e.target.value) || 0 }) }))))),
      h(Section, { title: t('defaults.invitation') }, h(Field, { label: t('defaults.days') }, h(Input, { type: 'number', value: String(q.days), onChange: (e) => setQ({ ...q, days: Number(e.target.value) || 1 }) }))),
      h(Section, null, h(Button, { variant: 'primary', onClick: () => {} }, t('access.save')))));
}

const KIND_ICON = { invite: 'user-plus', account: 'user', access: 'key', storage: 'server', disable: 'lock', delete: 'trash', failure: 'alert-triangle' };
const KIND_TONE = { invite: 'info', account: 'neutral', access: 'neutral', storage: 'neutral', disable: 'warning', delete: 'danger', failure: 'danger' };
const KINDS = ['all', 'invite', 'account', 'access', 'storage', 'disable', 'delete', 'failure'];

export function JournalView({ api }) {
  const t = api.i18n.t;
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const shown = JOURNAL.filter((e) => (kind === 'all' || e.kind === kind) && `${e.target} ${e.text} ${e.who}`.toLowerCase().includes(q.toLowerCase()));
  const days = [...new Set(shown.map((e) => e.at.slice(0, 10)))];
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    h('div', { style: { padding: '12px 16px 8px', display: 'flex', flexDirection: 'column', gap: 10, borderBottom: '1px solid var(--color-border)' } },
      h(SearchInput, { value: q, onChange: setQ, placeholder: t('journal.search'), label: t('journal.search') }),
      h(Segmented, { label: t('journal.kind'), value: kind, onChange: setKind, options: KINDS.map((k) => ({ value: k, label: t(`journal.kind.${k}`) })) })),
    h('div', { style: { flex: 1, overflowY: 'auto' } },
      shown.length === 0 ? h(EmptyState, { icon: 'clock', title: t('journal.empty'), description: t('journal.emptyHint'), compact: true })
        : days.map((day) => h('div', { key: day },
          h('div', { style: { padding: '14px 16px 4px', fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.03em', color: 'var(--color-muted-foreground)' } }, day),
          shown.filter((e) => e.at.startsWith(day)).map((e, i) => h(ListRow, { key: i, icon: KIND_ICON[e.kind],
            title: h('span', null, h('strong', { style: { fontWeight: 600 } }, e.target), ' ', e.text),
            subtitle: `${e.at.slice(11)} · ${e.who}`,
            actions: h(Badge, { tone: KIND_TONE[e.kind] }, t(`journal.kind.${e.kind}`)) }))))),
    h('div', { style: { padding: '8px 16px', borderTop: '1px solid var(--color-border)', fontSize: 12, color: 'var(--color-muted-foreground)' } }, t('journal.note')));
}
