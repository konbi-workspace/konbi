// Groups, Defaults and Journal (sample data).
import { createElement as h, useState } from 'react';
import { Badge, Button, Field, Input, ListRow, Stack, ToolbarButton } from '@plugin-host/ui';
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

export function JournalView({ api, narrow, openMenu }) {
  const t = api.i18n.t;
  return h('div', null,
    h(Header, { api, title: t('nav.journal'), narrow, openMenu }),
    h(Note, null, t('mock')),
    JOURNAL.length ? JOURNAL.map(([when, who, what], i) => h(ListRow, { key: i, title: what, subtitle: `${when} · ${who}`, icon: 'clock' })) : h(Note, null, t('journal.empty')));
}
