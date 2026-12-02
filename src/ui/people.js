// People: the list, and beside it the person (or the invitation), as Drive and Mail do.
import { createElement as h, useMemo, useState } from 'react';
import { Alert, Badge, Button, Checkbox, Field, Icon, Input, ListRow, ProgressBar, Row, SearchInput, Stack, Tabs, Text, ToolbarButton } from '@plugin-host/ui';
import { DOMAIN, PEOPLE } from '../lib/mock.js';
import { Header, Note, Section } from './parts.js';

const TONE = { active: 'success', invited: 'info', disabled: 'warning' };
const STEPS = ['ldap', 'mail', 'drive', 'photos', 'invite'];

export function PeopleView({ api, narrow, openMenu }) {
  const t = api.i18n.t;
  const [people, setPeople] = useState(PEOPLE);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(PEOPLE[1].uid);          // 'invite' = the form
  const shown = useMemo(() => people.filter((p) => `${p.name} ${p.uid} ${p.outside}`.toLowerCase().includes(q.toLowerCase())), [people, q]);
  const person = people.find((p) => p.uid === sel);
  const patch = (uid, change) => setPeople((l) => l.map((p) => (p.uid === uid ? { ...p, ...change } : p)));
  const showPane = !narrow || sel;

  const list = h('div', { style: { width: narrow ? '100%' : 340, flex: narrow ? '1 1 auto' : '0 0 340px', borderInlineEnd: narrow ? 0 : '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', minHeight: 0 } },
    h('div', { style: { padding: '8px 12px' } }, h(SearchInput, { value: q, onChange: setQ, placeholder: t('people.filter'), label: t('people.filter') })),
    h('div', { style: { overflowY: 'auto', flex: 1 } },
      shown.map((p) => h('div', { key: p.uid, style: { background: sel === p.uid ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent', cursor: 'pointer' }, onClick: () => setSel(p.uid) },
        h(ListRow, { title: p.name, subtitle: `${p.uid}@${DOMAIN}`, icon: 'user', actions: h(Badge, { tone: TONE[p.state] }, t(`state.${p.state}`)) })))));

  const pane = sel === 'invite'
    ? h(Invite, { api, narrow, openMenu, onClose: () => setSel(null), onSent: (p) => { setPeople((l) => [p, ...l]); setSel(p.uid); api.toast?.success?.(t('inv.sentTo', { address: p.outside })); } })
    : person ? h(Person, { key: person.uid, api, p: person, narrow, openMenu, patch: (c) => patch(person.uid, c), back: () => setSel(null), remove: () => { setPeople((l) => l.filter((x) => x.uid !== person.uid)); setSel(null); } })
    : h('div', { style: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' } }, h(Text, { tone: 'muted' }, t('people.none')));

  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    narrow && sel ? null : h(Header, { api, title: t('nav.people'), narrow, openMenu },
      h(ToolbarButton, { icon: 'user-plus', label: t('people.invite'), onClick: () => setSel('invite') })),
    h(Note, null, t('mock')),
    h('div', { style: { display: 'flex', flex: 1, minHeight: 0 } }, !narrow || !sel ? list : null, showPane ? h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' } }, pane) : null));
}

function Person({ api, p, narrow, openMenu, patch, back, remove }) {
  const t = api.i18n.t;
  const [tab, setTab] = useState('account');
  const failed = STEPS.some((s) => p.steps[s] === 'failed');
  const header = h(Header, { api, title: p.name, narrow, openMenu },
    narrow ? h(ToolbarButton, { icon: 'arrow-left', label: t('nav.close'), compact: true, onClick: back }) : null,
    h(Badge, { tone: TONE[p.state] }, t(`state.${p.state}`)));
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    header,
    h(Tabs, { label: p.name, value: tab, onChange: setTab, tabs: ['account', 'access', 'storage', 'danger'].map((id) => ({ id, label: t(`tab.${id}`) })) }),
    h('div', { style: { overflowY: 'auto', flex: 1, paddingBottom: 24 } },
      tab === 'account' ? h(Account, { api, p, patch, failed }) : tab === 'access' ? h(Access, { api, p, patch }) : tab === 'storage' ? h(Storage, { api, p }) : h(Danger, { api, p, remove })));
}

const Fact = ({ label, children }) => h('div', { style: { display: 'flex', gap: 12, padding: '6px 0', fontSize: 14 } },
  h('span', { style: { flex: '0 0 180px', color: 'var(--color-muted-foreground)' } }, label), h('span', { style: { flex: 1, minWidth: 0, overflowWrap: 'anywhere' } }, children));

function Account({ api, p, patch, failed }) {
  const t = api.i18n.t;
  const mark = (s) => (s === 'done' ? h(Icon, { name: 'circle-check' }) : s === 'failed' ? h(Icon, { name: 'alert-triangle' }) : h(Icon, { name: 'clock' }));
  return h('div', null,
    h(Section, null,
      h(Fact, { label: t('acc.name') }, p.name),
      h(Fact, { label: t('acc.username') }, p.uid),
      h(Fact, { label: t('acc.address') }, `${p.uid}@${DOMAIN}`),
      h(Fact, { label: t('acc.outside') }, p.outside),
      h(Fact, { label: t('acc.created') }, p.invited),
      h(Fact, { label: t('acc.lastSignIn') }, p.last || t('acc.never'))),
    h(Section, { title: t('acc.setup') },
      failed ? h(Alert, { tone: 'warning' }, t('acc.failed')) : null,
      STEPS.map((s) => h(ListRow, { key: s, title: t(`acc.step.${s}`), icon: mark(p.steps[s]),
        subtitle: t(`acc.${p.steps[s]}`),
        actions: p.steps[s] === 'failed' ? h(Button, { variant: 'secondary', onClick: () => patch({ steps: { ...p.steps, [s]: 'done' } }) }, t('acc.retry')) : null }))),
    h(Section, null,
      h(Row, null,
        p.state === 'invited' ? h(Button, { variant: 'secondary', onClick: () => {} }, t('acc.resend')) : h(Button, { variant: 'secondary', onClick: () => {} }, t('acc.reset')),
        p.state === 'disabled' ? h(Button, { variant: 'secondary', onClick: () => patch({ state: 'active' }) }, t('acc.enable')) : h(Button, { variant: 'secondary', onClick: () => patch({ state: 'disabled' }) }, t('acc.disable')))));
}

export function GroupChecks({ api, value, onChange }) {
  const t = api.i18n.t;
  return h(Stack, null, ['mail', 'files', 'konbi', 'lldap_admin'].map((g) => h(Checkbox, { key: g, checked: value.includes(g), label: t(`grp.${g}`), hint: t(`grp.${g}Help`),
    onChange: (on) => onChange(on ? [...value, g] : value.filter((x) => x !== g)) })));
}

function Access({ api, p, patch }) {
  const t = api.i18n.t;
  const [groups, setGroups] = useState(p.groups);
  const [aliases, setAliases] = useState(p.aliases);
  const [add, setAdd] = useState('');
  return h('div', null,
    h(Section, { title: t('access.groups') }, h(Text, { tone: 'muted' }, t('access.groupsHelp')), h('div', { style: { height: 8 } }), h(GroupChecks, { api, value: groups, onChange: setGroups })),
    h(Section, { title: t('access.aliases') },
      aliases.map((a) => h(ListRow, { key: a, title: a, icon: 'mail', actions: h(Button, { variant: 'secondary', onClick: () => setAliases(aliases.filter((x) => x !== a)) }, '×') })),
      h(Row, null, h(Input, { value: add, onChange: (e) => setAdd(e.target.value), placeholder: `name@${DOMAIN}` }), h(Button, { variant: 'secondary', onClick: () => { if (add) { setAliases([...aliases, add.includes('@') ? add : `${add}@${DOMAIN}`]); setAdd(''); } } }, t('access.aliasAdd')))),
    h(Section, null, h(Button, { variant: 'primary', onClick: () => patch({ groups, aliases }) }, t('access.save'))));
}

function Storage({ api, p }) {
  const t = api.i18n.t;
  return h('div', null, h(Section, null, ['mail', 'drive', 'photos'].map((k) => {
    const [used, quota] = p.quota[k];
    return h('div', { key: k, style: { padding: '8px 0' } },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 14, marginBottom: 6 } }, h('span', null, t(`stor.${k}`)), h('span', { style: { color: 'var(--color-muted-foreground)' } }, t('stor.of', { used: `${used} GB`, quota: `${quota} GB` }))),
      h(ProgressBar, { value: used / quota }));
  })));
}

function Danger({ api, p, remove }) {
  const t = api.i18n.t;
  const [typed, setTyped] = useState('');
  const [now, setNow] = useState(false);
  return h(Section, { title: t('danger.title') },
    h(Text, { tone: 'muted' }, t('danger.text')), h('div', { style: { height: 12 } }),
    h(Stack, null,
      h(Field, { label: t('danger.type') }, h(Input, { value: typed, onChange: (e) => setTyped(e.target.value), placeholder: p.uid })),
      h(Checkbox, { checked: now, onChange: setNow, label: t('danger.now') }),
      h('div', null, h(Button, { variant: 'destructive', disabled: typed !== p.uid, onClick: remove }, t('danger.delete', { name: p.name })))));
}

function Invite({ api, narrow, openMenu, onClose, onSent }) {
  const t = api.i18n.t;
  const [f, setF] = useState({ first: '', last: '', uid: '', outside: '', groups: ['mail', 'files', 'konbi'], mail: 2, drive: 5, photos: 5 });
  const set = (c) => setF((x) => ({ ...x, ...c }));
  const uid = f.uid || `${f.first}.${f.last}`.toLowerCase().replace(/[^a-z0-9.]/g, '').replace(/^\.|\.$/g, '');
  const ok = f.first && f.last && uid && /^\S+@\S+\.\S+$/.test(f.outside);
  const send = () => onSent({ uid, name: `${f.first} ${f.last}`, outside: f.outside, state: 'invited', groups: f.groups, aliases: [], last: null, invited: new Date().toISOString().slice(0, 10),
    quota: { mail: [0, f.mail], drive: [0, f.drive], photos: [0, f.photos] }, steps: { ldap: 'done', mail: 'done', drive: 'done', photos: 'done', invite: 'done' } });
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    h(Header, { api, title: t('inv.title'), narrow, openMenu }, h(Button, { variant: 'secondary', onClick: onClose }, t('inv.cancel'))),
    h('div', { style: { overflowY: 'auto', flex: 1, padding: '8px 16px 24px', maxWidth: 560 } },
      h(Stack, null,
        h(Row, null, h(Field, { label: t('inv.first') }, h(Input, { value: f.first, onChange: (e) => set({ first: e.target.value }) })), h(Field, { label: t('inv.last') }, h(Input, { value: f.last, onChange: (e) => set({ last: e.target.value }) }))),
        h(Field, { label: t('inv.username'), hint: t('inv.usernameHelp', { address: `${uid || '…'}@${DOMAIN}` }) }, h(Input, { value: f.uid, onChange: (e) => set({ uid: e.target.value }), placeholder: uid })),
        h(Field, { label: t('inv.outside'), hint: t('inv.outsideHelp') }, h(Input, { value: f.outside, onChange: (e) => set({ outside: e.target.value }), placeholder: 'name@example.org' })),
        h(Section, { title: t('inv.groups') }, h(GroupChecks, { api, value: f.groups, onChange: (groups) => set({ groups }) })),
        h(Section, { title: t('inv.quotas') },
          h(Row, null, ['mail', 'drive', 'photos'].map((k) => h(Field, { key: k, label: `${t(`stor.${k}`)} (GB)` }, h(Input, { type: 'number', value: String(f[k]), onChange: (e) => set({ [k]: Number(e.target.value) || 0 }) }))))),
        ok ? h(Text, { tone: 'muted' }, t('inv.sentTo', { address: f.outside })) : null,
        h('div', null, h(Button, { variant: 'primary', disabled: !ok, onClick: send }, t('inv.send'))))));
}
