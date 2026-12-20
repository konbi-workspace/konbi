// Groups: the list, and beside it the group (members, addresses, name and delete) or a new one.
import { createElement as h, useState } from 'react';
import { Badge, Button, Checkbox, Field, Input, Icon, ListRow, Row, SearchInput, Stack, Text } from '@plugin-host/ui';
import { errorText } from '../lib/service.js';
import { Loaded, Note, Section, useLoad } from './parts.js';
import { Bar, DetailTitle } from './bar.js';

const ACCESS = ['mail', 'files', 'lldap_admin'];
const local = (address) => String(address || '').split('@')[0];

export function groupLabel(t, name) {
  const key = `grp.${name}`; const label = t(key);
  return label === key ? name : label;
}

export function GroupsView({ api, svc, narrow, sel: at, go }) {
  const t = api.i18n.t;
  const state = useLoad(async () => {
    const [groups, people] = await Promise.all([svc.groups(), svc.people()]);
    return { groups: groups.filter((g) => !g.system), people };
  }, [svc]);
  const [q, setQ] = useState('');
  const [own, setOwn] = useState(null);
  const sel = go ? (at === null || at === 'new' ? at : Number(at)) : own;   // a group id, or 'new'
  const setSel = go || setOwn;
  const groups = state.data?.groups || [];
  const group = groups.find((g) => g.id === sel);
  const shown = groups.filter((g) => `${g.name} ${groupLabel(t, g.name)} ${g.mail}`.toLowerCase().includes(q.toLowerCase()));
  // Runs a change, then shows what the server now has. True when it went through.
  const act = async (change, said) => {
    try { await change(); await state.reload(); if (said) api.toast.success(said); return true; }
    catch (e) { api.toast.error(errorText(t, e)); await state.reload(); return false; }
  };
  const list = h('div', { style: { width: narrow ? '100%' : 300, flex: narrow ? '1 1 auto' : '0 0 300px', borderInlineEnd: narrow ? 0 : '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', minHeight: 0 } },
    h('div', { style: { overflowY: 'auto', flex: 1 } },
      shown.length === 0 ? h(Note, null, t('groups.empty')) : null,
      shown.map((g) => h('div', { key: g.id, 'data-group': g.name },
        h(ListRow, { title: groupLabel(t, g.name), icon: h(Icon, { name: 'users' }), subtitle: [t('groups.members', { count: g.members }), g.mail || null].filter(Boolean).join(' · '),
          selected: sel === g.id, onClick: () => setSel(g.id), actions: g.team ? h(Badge, { tone: 'info' }, t('groups.team')) : null })))));

  let pane;
  if (sel === 'new') pane = h(NewGroup, { api, narrow, onCancel: () => setSel(null), onCreate: async (name) => {
    let made = null;
    if (await act(async () => { made = (await svc.createGroup(name)).find((g) => g.name === name); }, t('groups.created'))) setSel(made?.id ?? null);
  } });
  else if (group) pane = h(Group, { key: `${group.id} ${group.name}`, api, svc, group, people: state.data.people, act, narrow, gone: () => setSel(null) });
  else pane = h('div', { style: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' } }, h(Text, { tone: 'muted' }, t('groups.none')));

  const detail = sel !== null;
  const title = sel === 'new' ? t('groups.new') : group ? groupLabel(t, group.name) : t('nav.groups');
  return h(Loaded, { api, state }, () => h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    narrow && detail ? h(Bar, { title, back: () => setSel(null) })
      : h(Bar, { title: t('nav.groups'), search: { value: q, onChange: setQ, placeholder: t('groups.filter'), label: t('groups.filter') }, action: { icon: 'plus', label: t('groups.new'), onClick: () => setSel('new') } }),
    h('div', { style: { display: 'flex', flex: 1, minHeight: 0 } }, !narrow || !detail ? list : null,
      !narrow || detail ? h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' } }, pane) : null)));
}

function NewGroup({ api, narrow, onCancel, onCreate }) {
  const t = api.i18n.t;
  const [name, setName] = useState('');
  return h('div', null,
    narrow ? null : h(DetailTitle, { title: t('groups.new') }, h(Button, { variant: 'secondary', onClick: onCancel }, t('inv.cancel'))),
    h(Section, null, h(Stack, null,
      h(Field, { label: t('groups.name'), hint: t('groups.newHelp') }, h(Input, { value: name, onChange: (e) => setName(e.target.value) })),
      h('div', null, h(Button, { variant: 'primary', disabled: !name.trim(), onClick: () => onCreate(name.trim().replace(/\s+/g, ' ')) }, t('groups.create'))))));
}

// One page to scroll: members, addresses, then renaming and deleting.
function Group({ api, svc, group, people, act, narrow, gone }) {
  const t = api.i18n.t;
  const addresses = !ACCESS.includes(group.name);
  const title = groupLabel(t, group.name);
  const props = { api, svc, group, people, act, gone };
  const badge = group.protected ? h(Badge, null, t('groups.builtIn')) : null;
  return h('div', { style: { overflowY: 'auto', height: '100%', paddingBottom: 24 } },
    narrow ? (badge ? h('div', { style: { padding: '12px 16px 0' } }, badge) : null) : h(DetailTitle, { title }, badge),
    h('div', { style: { maxWidth: 640 } }, h(Members, props), addresses ? h(Addresses, props) : null, group.protected ? null : h(Settings, props)));
}

function Members({ api, svc, group, people, act }) {
  const t = api.i18n.t;
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState([]);
  const members = people.filter((p) => group.uids.includes(p.uid));
  const others = people.filter((p) => !group.uids.includes(p.uid) && p.state !== 'disabled' && `${p.name} ${p.uid}`.toLowerCase().includes(q.toLowerCase()));
  const chosen = picked.filter((u) => others.some((p) => p.uid === u) || !group.uids.includes(u));
  return h('div', null,
    h(Section, { title: t('groups.tab.members') },
      group.team ? h(Text, { tone: 'muted' }, t('groups.teamHelp')) : null,
      members.length === 0 ? h(Text, { tone: 'muted' }, t('groups.noMembers')) : null,
      members.map((p) => h(ListRow, { key: p.uid, title: p.name, subtitle: p.mail, icon: h(Icon, { name: 'user' }),
        actions: h(Button, { variant: 'secondary', onClick: () => act(() => svc.setMembers(group.id, { remove: [p.uid] }), t('people.saved')) }, t('groups.remove')) }))),
    h(Section, { title: t('groups.add') },
      h(Stack, null,
        h(SearchInput, { value: q, onChange: setQ, placeholder: t('people.filter'), label: t('people.filter') }),
        others.length === 0 ? h(Text, { tone: 'muted' }, t('groups.nobody')) : others.map((p) => h(Checkbox, { key: p.uid, checked: chosen.includes(p.uid), label: p.name, hint: p.mail,
          onChange: (on) => setPicked(on ? [...chosen, p.uid] : chosen.filter((u) => u !== p.uid)) })),
        h('div', null, h(Button, { variant: 'primary', disabled: !chosen.length, onClick: async () => { if (await act(() => svc.setMembers(group.id, { add: chosen }), t('people.saved'))) setPicked([]); } },
          t('groups.addSelected', { count: chosen.length }))))));
}

function Addresses({ api, svc, group, act }) {
  const t = api.i18n.t;
  const [mail, setMail] = useState(local(group.mail));
  const [aliases, setAliases] = useState(group.aliases);
  const [add, setAdd] = useState('');
  const domain = group.mail ? `@${group.mail.split('@')[1]}` : '';
  const push = () => { const v = add.trim(); if (v) { setAliases([...aliases, v]); setAdd(''); } };
  return h('div', null,
    h(Section, { title: t('groups.address') },
      h(Field, { label: t('groups.main'), hint: group.team ? t('groups.teamAddress') : t('groups.mainHelp', { domain }) },
        h(Input, { value: group.team ? group.mail : mail, readOnly: group.team, onChange: (e) => setMail(e.target.value), placeholder: 'name' }))),
    h(Section, { title: t('access.aliases') },
      aliases.map((a) => h(ListRow, { key: a, title: a, icon: h(Icon, { name: 'mail' }), actions: h(Button, { variant: 'secondary', onClick: () => setAliases(aliases.filter((x) => x !== a)) }, t('groups.remove')) })),
      h(Row, null, h(Input, { value: add, onChange: (e) => setAdd(e.target.value), placeholder: 'name', 'aria-label': t('access.aliases') }), h(Button, { variant: 'secondary', onClick: push }, t('groups.addAddress')))),
    h(Section, null, h(Button, { variant: 'primary', onClick: () => act(() => svc.changeGroup(group.id, { ...(group.team ? {} : { mail: mail.trim() }), aliases: add.trim() ? [...aliases, add.trim()] : aliases }), t('people.saved')) }, t('access.save'))));
}

function Settings({ api, svc, group, act, gone }) {
  const t = api.i18n.t;
  const [name, setName] = useState(group.name);
  const [typed, setTyped] = useState('');
  return h('div', null,
    h(Section, { title: t('groups.rename') }, h(Stack, null,
      h(Field, { label: t('groups.name'), hint: t('groups.renameHelp') }, h(Input, { value: name, onChange: (e) => setName(e.target.value) })),
      h('div', null, h(Button, { variant: 'primary', disabled: !name.trim() || name.trim() === group.name, onClick: () => act(() => svc.changeGroup(group.id, { name: name.trim() }), t('groups.renamed')) }, t('groups.rename'))))),
    h(Section, { title: t('groups.delete') }, h(Stack, null,
      h(Text, { tone: 'muted' }, t('groups.deleteHelp')),
      h(Field, { label: t('groups.typeName') }, h(Input, { value: typed, onChange: (e) => setTyped(e.target.value), placeholder: group.name })),
      h('div', null, h(Button, { variant: 'destructive', disabled: typed !== group.name, onClick: async () => { if (await act(() => svc.deleteGroup(group.id, typed), t('groups.deleted'))) gone(); } }, t('groups.delete'))))));
}
