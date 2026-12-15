// People: the list, and beside it the person (or the invitation), as Drive and Mail do.
import { createElement as h, useMemo, useState } from 'react';
import { Alert, Badge, Button, Checkbox, Field, Icon, Input, ListRow, ProgressBar, Row, SearchInput, Stack, Tabs, Text, ToolbarButton } from '@plugin-host/ui';
import { errorText } from '../lib/service.js';
import { when } from '../lib/mail.js';
import { Header, Loaded, Note, Section, useLoad } from './parts.js';

const TONE = { active: 'success', invited: 'info', disabled: 'warning' };
const STEPS = ['ldap', 'mail', 'drive', 'photos', 'invite'];
const GROUPS = ['mail', 'files', 'lldap_admin'];

export function PeopleView({ api, svc, narrow }) {
  const t = api.i18n.t;
  const state = useLoad(() => svc.people(), [svc]);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null);            // a uid, or 'invite'
  const [link, setLink] = useState(null);          // {uid, link}: shown once
  const people = state.data || [];
  const shown = useMemo(() => people.filter((p) => `${p.name} ${p.uid} ${p.outside}`.toLowerCase().includes(q.toLowerCase())), [people, q]);
  const person = people.find((p) => p.uid === sel);
  const fail = (e) => api.toast.error(errorText(t, e));
  const done = async (uid, result) => {                       // result: {person, link} or a person
    const p = result?.person || result;
    await state.reload();
    if (result?.link) setLink({ uid: p.uid, name: p.name, address: p.outside, link: result.link, message: result.message, failed: !!result.mailFailed, sentTo: result.sentTo || null });
    else setLink(null);
    if (result?.sentTo && !result?.link) api.toast.success(t('link.sentMail', { address: result.sentTo }));
    setSel(p?.uid || uid);
  };
  const act = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { fail(e); return null; } };

  const list = h('div', { style: { width: narrow ? '100%' : 340, flex: narrow ? '1 1 auto' : '0 0 340px', borderInlineEnd: narrow ? 0 : '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', minHeight: 0 } },
    h('div', { style: { padding: '8px 12px' } }, h(SearchInput, { value: q, onChange: setQ, placeholder: t('people.filter'), label: t('people.filter') })),
    h('div', { style: { overflowY: 'auto', flex: 1 } },
      shown.length === 0 ? h(Note, null, people.length ? t('people.noMatch') : t('people.empty')) : null,
      shown.map((p) => h('div', { key: p.uid, style: { background: sel === p.uid ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent', cursor: 'pointer' }, onClick: () => setSel(p.uid) },
        h(ListRow, { title: p.name, subtitle: p.mail, icon: 'user', actions: h(Badge, { tone: TONE[p.state] }, t(`state.${p.state}`)) })))));

  let pane;
  if (link) pane = h(LinkView, { api, info: link, onClose: () => setLink(null) });
  else if (sel === 'invite') pane = h(Invite, { api, svc, narrow, onClose: () => setSel(null), onDone: act(async (f) => { const r = await svc.invite(f); await done(null, r); }) });
  else if (person) pane = h(Person, { key: person.uid, api, svc, p: person, narrow, back: () => setSel(null), act, done, reload: state.reload, gone: async () => { setSel(null); await state.reload(); } });
  else pane = h('div', { style: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' } }, h(Text, { tone: 'muted' }, t('people.none')));

  return h(Loaded, { api, state }, () => h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    narrow && (sel || link) ? null : h(Header, { title: t('nav.people') }, h(ToolbarButton, { icon: 'user-plus', label: t('people.invite'), onClick: () => { setLink(null); setSel('invite'); } })),
    h('div', { style: { display: 'flex', flex: 1, minHeight: 0 } }, !narrow || !(sel || link) ? list : null,
      !narrow || sel || link ? h('div', { style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' } }, pane) : null)));
}

function LinkView({ api, info, onClose }) {
  const t = api.i18n.t;
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(info.link); setCopied(true); } catch { /* the link is selectable */ } };
  // The administrator's own message: the composer opens filled in, and they press Send.
  const write = () => info.message && api.compose.open({ to: [info.message.to], subject: info.message.subject, body: info.message.body });
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    h(Header, { title: `${t('link.title')}: ${info.name}` }, h(Button, { variant: 'secondary', onClick: onClose }, t('link.close'))),
    h(Section, null,
      info.failed ? h(Alert, { tone: 'warning' }, t('link.failed')) : null,
      info.failed ? h('div', { style: { height: 12 } }) : null,
      // Mailed or not, the link shows here: only now, since only its hash is kept.
      h(Text, null, info.sentTo ? t('link.sentText', { name: info.name, address: info.sentTo, days: 7 }) : t('link.text', { name: info.name, address: info.address || '…', days: 7 })), h('div', { style: { height: 12 } }),
      info.message ? h(Button, { variant: 'primary', onClick: write }, t('link.write')) : null,
      h('div', { style: { height: 20 } }),
      h(Text, { tone: 'muted' }, info.sentTo ? t('link.here') : t('link.orCopy')), h('div', { style: { height: 8 } }),
      h(Input, { readOnly: true, value: info.link, onFocus: (e) => e.target.select() }), h('div', { style: { height: 8 } }),
      h(Button, { variant: 'secondary', onClick: copy }, copied ? t('link.copied') : t('link.copy'))));
}

function Person({ api, svc, p, narrow, back, act, done, reload, gone }) {
  const t = api.i18n.t;
  const [tab, setTab] = useState('account');
  const header = h(Header, { title: p.name },
    narrow ? h(ToolbarButton, { icon: 'arrow-left', label: t('nav.close'), compact: true, onClick: back }) : null,
    h(Badge, { tone: TONE[p.state] }, t(`state.${p.state}`)));
  const common = { api, svc, p, act, done, reload, gone };
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    header,
    h(Tabs, { label: p.name, value: tab, onChange: setTab, tabs: ['account', 'access', 'storage', 'danger'].map((id) => ({ id, label: t(`tab.${id}`) })) }),
    h('div', { style: { overflowY: 'auto', flex: 1, paddingBottom: 24 } },
      tab === 'account' ? h(Account, common) : tab === 'access' ? h(Access, common) : tab === 'storage' ? h(Storage, common) : h(Danger, common)));
}

const Fact = ({ label, children }) => h('div', { style: { display: 'flex', gap: 12, padding: '6px 0', fontSize: 14 } },
  h('span', { style: { flex: '0 0 180px', color: 'var(--color-muted-foreground)' } }, label), h('span', { style: { flex: 1, minWidth: 0, overflowWrap: 'anywhere' } }, children));

// The name people see and the outside address (invitations and resets go there).
function Profile({ api, svc, p, act, reload }) {
  const t = api.i18n.t;
  const [name, setName] = useState(p.name);
  const [outside, setOutside] = useState(p.outside || '');
  const change = { ...(name.trim() && name.trim() !== p.name ? { name: name.trim() } : {}), ...(outside.trim() && outside.trim().toLowerCase() !== (p.outside || '') ? { outside: outside.trim() } : {}) };
  return h(Stack, null,
    h(Field, { label: t('acc.name') }, h(Input, { value: name, onChange: (e) => setName(e.target.value) })),
    h(Field, { label: t('acc.outside') }, h(Input, { type: 'email', value: outside, onChange: (e) => setOutside(e.target.value), placeholder: 'name@example.org' })),
    h('div', null, h(Button, { variant: 'primary', disabled: !Object.keys(change).length, onClick: act(async () => { await svc.update(p.uid, change); await reload(); api.toast.success(t('people.saved')); }) }, t('access.save'))));
}

function Account({ api, svc, p, act, done, reload }) {
  const t = api.i18n.t;
  const failed = STEPS.filter((s) => p.steps[s] === 'failed');
  const mark = (s) => (s === 'done' ? 'circle-check' : s === 'failed' ? 'alert-triangle' : 'clock');
  return h('div', null,
    h(Section, { title: t('acc.profile') }, h(Profile, { api, svc, p, act, reload })),
    h(Section, null,
      h(Fact, { label: t('acc.username') }, p.uid),
      h(Fact, { label: t('acc.address') }, p.mail),
      h(Fact, { label: t('acc.created') }, p.invited),
      h(Fact, { label: t('acc.lastSignIn') }, p.last ? when(api.i18n.getLocale?.(), p.last, true) : t('acc.never'))),
    h(Section, { title: t('acc.setup') },
      p.state === 'disabled' ? null : STEPS.map((s) => h(ListRow, { key: s, title: t(`acc.step.${s}`), icon: mark(p.steps[s]), subtitle: t(`acc.${p.steps[s]}`) })),
      failed.length ? h(Row, null, h(Button, { variant: 'secondary', onClick: act(async () => { await done(p.uid, await svc.retry(p.uid)); }) }, t('acc.retry'))) : null),
    h(Section, null,
      h(Row, null,
        p.state === 'disabled' ? null : h(Button, { variant: 'secondary', onClick: act(async () => { await done(p.uid, await svc.newLink(p.uid)); }) }, p.state === 'invited' ? t('acc.resend') : t('acc.sendLink')),
        p.state === 'disabled'
          ? h(Button, { variant: 'secondary', onClick: act(async () => { await done(p.uid, await svc.enable(p.uid)); }) }, t('acc.enable'))
          : h(Button, { variant: 'secondary', onClick: act(async () => { await svc.disable(p.uid); await reload(); }) }, t('acc.disable')))));
}

export function GroupChecks({ api, value, onChange, groups = GROUPS }) {
  const t = api.i18n.t;
  return h(Stack, null, groups.map((g) => {
    const label = t(`grp.${g}`); const named = label !== `grp.${g}`;
    return h(Checkbox, { key: g, checked: value.includes(g), label: named ? label : g, hint: named ? t(`grp.${g}Help`) : undefined,
      onChange: (on) => onChange(on ? [...value, g] : value.filter((x) => x !== g)) });
  }));
}

function Access({ api, svc, p, act, reload }) {
  const t = api.i18n.t;
  const groupsState = useLoad(() => svc.groups(), [svc]);
  const [groups, setGroups] = useState(p.groups);
  const [aliases, setAliases] = useState(p.aliases);
  const [add, setAdd] = useState('');
  const names = (groupsState.data || []).filter((g) => !g.system).map((g) => g.name);
  return h('div', null,
    h(Section, { title: t('access.groups') }, h(Text, { tone: 'muted' }, t('access.groupsHelp')), h('div', { style: { height: 8 } }), h(GroupChecks, { api, value: groups, onChange: setGroups, groups: names.length ? names : GROUPS })),
    h(Section, { title: t('access.aliases') },
      aliases.map((a) => h(ListRow, { key: a, title: a, icon: 'mail', actions: h(Button, { variant: 'secondary', onClick: () => setAliases(aliases.filter((x) => x !== a)) }, '×') })),
      h(Row, null, h(Input, { value: add, onChange: (e) => setAdd(e.target.value), placeholder: 'name' }), h(Button, { variant: 'secondary', onClick: () => { const v = add.trim(); if (v) { setAliases([...aliases, v]); setAdd(''); } } }, t('access.aliasAdd')))),
    h(Section, null, h(Button, { variant: 'primary', onClick: act(async () => { await svc.update(p.uid, { groups, aliases }); await reload(); api.toast.success(t('people.saved')); }) }, t('access.save'))));
}

const GB = 1024 ** 3;
const gb = (bytes) => Math.round((bytes / GB) * 10) / 10;

function Storage({ api, svc, p, act, reload }) {
  const t = api.i18n.t;
  const [total, setTotal] = useState(p.space.total || 5);
  const { used } = p.space;
  const known = ['drive', 'photos'].filter((k) => typeof used[k] === 'number');
  const sum = known.reduce((n, k) => n + used[k], 0);
  return h('div', null, h(Section, { title: t('tab.storage') },
    known.length && p.space.total ? h('div', null,
      h('div', { style: { fontSize: 14, marginBottom: 6 } }, t('stor.used', { used: gb(sum), total: p.space.total })),
      h(ProgressBar, { value: Math.min(1, sum / (p.space.total * GB)), label: t('tab.storage') }),
      h('div', { style: { fontSize: 12, color: 'var(--color-muted-foreground)', marginTop: 6 } },
        `${t('stor.files')} ${gb(used.drive || 0)} GB · ${t('stor.photosShort')} ${gb(used.photos || 0)} GB · ${t('stor.mailUnknown')}` + (p.space.at ? ` · ${t('stor.updated', { at: p.space.at })}` : '')))
      : h(Text, { tone: 'muted' }, p.space.total ? t('stor.notMeasured') : t('stor.noLimit')),
    h('div', { style: { height: 20 } }),
    h(Text, { tone: 'muted' }, t('stor.help')), h('div', { style: { height: 12 } }),
    h(Stack, null,
      h(Field, { label: t('stor.total') }, h(Input, { type: 'number', min: 0.1, step: 0.5, value: String(total), onChange: (e) => setTotal(Number(e.target.value) || 0) })),
      h('div', null, h(Button, { variant: 'primary', onClick: act(async () => { await svc.update(p.uid, { total }); await reload(); api.toast.success(t('people.saved')); }) }, t('stor.save'))))));
}

function Danger({ api, svc, p, act, gone }) {
  const t = api.i18n.t;
  const [typed, setTyped] = useState('');
  return h(Section, { title: t('danger.title') },
    h(Text, { tone: 'muted' }, t('danger.text')), h('div', { style: { height: 12 } }),
    h(Stack, null,
      h(Field, { label: t('danger.type') }, h(Input, { value: typed, onChange: (e) => setTyped(e.target.value), placeholder: p.uid })),
      h('div', null, h(Button, { variant: 'destructive', disabled: typed !== p.uid, onClick: act(async () => { await svc.remove(p.uid, typed); api.toast.success(t('danger.done')); await gone(); }) }, t('danger.delete', { name: p.name })))));
}

function Invite({ api, svc, narrow, onClose, onDone }) {
  const t = api.i18n.t;
  const defaults = useLoad(() => svc.defaults(), [svc]);
  const groupsState = useLoad(() => svc.groups(), [svc]);
  const [f, setF] = useState(null);
  const d = defaults.data;
  const form = f || (d ? { first: '', last: '', uid: '', outside: '', groups: d.groups, total: d.total } : null);
  const set = (c) => setF({ ...form, ...c });
  if (!form) return h(Loaded, { api, state: defaults }, () => null);
  const uid = form.uid || `${form.first}.${form.last}`.toLowerCase().replace(/[^a-z0-9.]/g, '').replace(/^\.|\.$/g, '');
  const ok = form.first && form.last && uid && /^\S+@\S+\.\S+$/.test(form.outside);
  const names = (groupsState.data || []).filter((g) => !g.system).map((g) => g.name);
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    h(Header, { title: t('inv.title') }, h(Button, { variant: 'secondary', onClick: onClose }, t('inv.cancel'))),
    h('div', { style: { overflowY: 'auto', flex: 1, padding: '8px 16px 24px', maxWidth: 560 } },
      h(Stack, null,
        h(Row, null, h(Field, { label: t('inv.first') }, h(Input, { value: form.first, onChange: (e) => set({ first: e.target.value }) })), h(Field, { label: t('inv.last') }, h(Input, { value: form.last, onChange: (e) => set({ last: e.target.value }) }))),
        h(Field, { label: t('inv.username'), hint: t('inv.usernameHelp', { address: `${uid || '…'}@${(d && d.domain) || ''}` }) }, h(Input, { value: form.uid, onChange: (e) => set({ uid: e.target.value }), placeholder: uid })),
        h(Field, { label: t('inv.outside'), hint: t('inv.outsideHelp') }, h(Input, { value: form.outside, onChange: (e) => set({ outside: e.target.value }), placeholder: 'name@example.org' })),
        h(Section, { title: t('inv.groups') }, h(GroupChecks, { api, value: form.groups, onChange: (groups) => set({ groups }), groups: names.length ? names : GROUPS })),
        h(Field, { label: t('inv.space') }, h(Input, { type: 'number', min: 0.1, step: 0.5, value: String(form.total), onChange: (e) => set({ total: Number(e.target.value) || 0 }) })),
        h('div', null, h(Button, { variant: 'primary', disabled: !ok, onClick: () => onDone({ first: form.first, last: form.last, uid: form.uid || undefined, outside: form.outside, groups: form.groups, total: form.total }) }, t('inv.send'))))));
}
