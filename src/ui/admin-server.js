// The server's settings (SPEC 8, M5), one page of titled sections like the app's own
// settings: what it is called, its pictures, who may sign up, names nobody may take,
// neighbours and connected apps.
import { createElement as h, useRef, useState } from 'react';
import { Button, Field, Input, Loading, RowAction, Section, Select, SettingRow, Textarea } from '@plugin-host/ui';
import { changes } from '../lib/admin.js';
import { ADMISSION, APP_POLICIES, MAX_BLOCKED, blockedList, configProblem, neighbourOrigin } from '../lib/admin-server.js';
import { getApi } from '../lib/host.js';
import { clip, failed, fields, note, problemLine, useDraft, useRead, when } from './admin-form.js';
import { useSubscription } from './hooks.js';
import { line, muted } from './parts.js';

const PICTURES = 'image/png,image/jpeg,image/gif,image/webp';
const retry = (read, what) => h('div', null, problemLine(`${what} couldn’t be read.`), h(Button, { size: 'sm', variant: 'secondary', icon: 'refresh', onClick: read.reload }, 'Retry'));

/** `read` once, then `Body` with the value: a new one after each reload. */
function Part({ title, description, read, what, children }) {
  const [last, setLast] = useState(undefined);
  if (read.value !== undefined && read.value !== last) setLast(read.value);
  const value = read.value ?? last;
  return h(Section, { title, description }, read.error ? retry(read, what) : value === undefined ? h(Loading, { label: `Reading ${what.toLowerCase()}` }) : children(value));
}

function General({ services, saved, reload }) {
  const start = { name: saved.name, description: saved.description, motd: saved.motd, welcome: saved.welcome, admission: saved.admission };
  const { draft, set, busy, run } = useDraft(start);
  const change = changes(start, draft);
  const changed = Object.keys(change).length > 0;
  const problem = configProblem(draft);
  const save = (e) => {
    e.preventDefault();
    if (!changed || problem || busy) return;
    run(async () => { await services.admin.updateConfig(change); getApi().toast.success('Server saved.'); reload(); }, 'The server’s settings couldn’t be saved.');
  };
  const text = (field, label, rows, hint, placeholder) => h(Field, { label, hint }, rows
    ? h(Textarea, { value: draft[field], onChange: set(field), rows, 'aria-label': label })
    : h(Input, { value: draft[field], onChange: set(field), 'aria-label': label, autoComplete: 'off', placeholder }));
  return h('form', { onSubmit: save, style: fields },
    text('name', 'Name', 0, 'Left empty, the server’s default name is shown.', saved.shownName), text('description', 'Description', 2), text('motd', 'Message of the day', 2), text('welcome', 'Welcome message', 4, 'Shown to people before they sign in.'),
    h(SettingRow, { label: 'Signing up', htmlFor: 'server-admission', description: 'For people who make their own account, where the server allows that.' },
      h(Select, { id: 'server-admission', value: draft.admission, options: ADMISSION, onChange: set('admission') })),
    problemLine(problem),
    h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !changed || !!problem }, 'Save')));
}

function Picture({ services, label, url, wide, upload, remove, most, reload }) {
  useSubscription(services.avatars, services.avatars.version);
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const run = (work, wrong) => { setBusy(true); work().then(reload).catch((error) => failed(wrong, error)).finally(() => setBusy(false)); };
  const chosen = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (most && file.size > most) { failed(`That picture is too big (at most ${Math.floor(most / 1024 / 1024)} MB).`); return; }
    run(() => upload(file), `The ${label.toLowerCase()} couldn’t be saved.`);
  };
  const address = url ? services.avatars.address(url) : undefined;
  const box = { width: wide ? 160 : 56, height: wide ? 84 : 56, borderRadius: 8, border: line, objectFit: 'cover', background: 'var(--color-muted)' };
  return h('div', { 'data-picture': label, style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
    address ? h('img', { src: address, alt: label, style: box }) : h('span', { role: 'img', 'aria-label': `No ${label.toLowerCase()}`, style: { ...box, display: 'block' } }),
    h('input', { ref: input, type: 'file', accept: PICTURES, 'aria-label': `${label} file`, tabIndex: -1, onChange: chosen, style: { display: 'none' } }),
    h(Button, { variant: 'secondary', icon: 'upload', busy, disabled: busy, onClick: () => input.current?.click() }, `Upload ${label.toLowerCase()}`),
    url ? h(Button, { variant: 'ghost', icon: 'trash', disabled: busy, onClick: () => run(remove, `The ${label.toLowerCase()} couldn’t be removed.`) }, `Remove ${label.toLowerCase()}`) : null);
}

function Blocked({ services, saved, reload }) {
  const { draft, set, busy, run } = useDraft({ text: saved.join('\n') });
  const names = blockedList(draft.text);
  const changed = names.join('\n') !== saved.join('\n');
  const save = (e) => {
    e.preventDefault();
    if (!changed || busy || names.length > MAX_BLOCKED) return;
    run(async () => { await services.admin.setBlocked(names); getApi().toast.success('Blocked names saved.'); reload(); }, 'The names couldn’t be saved.');
  };
  return h('form', { onSubmit: save, style: fields },
    h(Textarea, { value: draft.text, onChange: set('text'), rows: 5, 'aria-label': 'Blocked usernames', placeholder: 'One name per line' }),
    names.length > MAX_BLOCKED ? problemLine(`At most ${MAX_BLOCKED} names.`) : null,
    h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !changed || names.length > MAX_BLOCKED }, 'Save names')));
}

const row = (key, title, subtitle, control) => h('div', { key, 'data-row': title, style: { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: line } },
  h('span', { style: { flex: 1, minWidth: 0 } },
    h('span', { style: { display: 'block', fontSize: 14, ...clip } }, title),
    subtitle ? h('span', { style: { display: 'block', fontSize: 12, color: muted, ...clip } }, subtitle) : null),
  control);

function Neighbours({ services, list, reload }) {
  const { draft, set, busy, run } = useDraft({ origin: '' });
  const origin = neighbourOrigin(draft.origin);
  const change = (work, wrong) => run(async () => { try { await work(); } finally { reload(); } }, wrong);
  const add = (e) => {
    e.preventDefault();
    if (!origin || busy) return;
    change(async () => { await services.admin.addNeighbour(origin); set('origin')(''); }, 'The neighbour couldn’t be added.');
  };
  const remove = async (n) => {
    const sure = await getApi().ui.confirm({ title: `Remove ${n.origin}?`, message: 'It leaves the list this server shows to others.', confirmLabel: 'Remove', danger: true });
    if (sure) change(() => services.admin.removeNeighbour(n), 'The neighbour couldn’t be removed.');
  };
  return h('div', { style: fields },
    h('div', { 'data-testid': 'neighbours' }, list.map((n) => row(n.id, n.origin, null, h(RowAction, { icon: 'trash', label: `Remove ${n.origin}`, danger: true, onClick: () => remove(n) }))),
      list.length ? null : note('None. Nothing about this server is recommended.')),
    h('form', { onSubmit: add, style: { display: 'flex', gap: 8, alignItems: 'flex-end' } },
      h('div', { style: { flex: 1, minWidth: 0 } }, h(Field, { label: 'Add a server' }, h(Input, { value: draft.origin, onChange: set('origin'), 'aria-label': 'Add a server', placeholder: 'chat.example.org', autoComplete: 'off', inputMode: 'url' }))),
      h(Button, { type: 'submit', variant: 'secondary', busy, disabled: busy || !origin }, 'Add')));
}

function Apps({ services, list, reload }) {
  const [busy, setBusy] = useState(null);
  const change = (id, policy) => {
    setBusy(id);
    services.admin.setAppPolicy(id, policy).catch((error) => failed('The app couldn’t be changed.', error)).finally(() => { reload(); setBusy(null); });
  };
  return h('div', { 'data-testid': 'apps' }, list.map((a) => row(a.id, a.name, [a.origin, `${a.users} ${a.users === 1 ? 'person' : 'people'}`, a.lastAt ? `last ${when(a.lastAt)}` : null].filter(Boolean).join(' · '),
    h(Select, { 'aria-label': `Sign-in for ${a.name}`, value: a.policy, options: APP_POLICIES, disabled: busy !== null, onChange: (policy) => change(a.id, policy) }))),
  list.length ? null : note('No app has signed in yet.'));
}

function Manage({ server, services }) {
  const config = useRead(() => services.admin.config(), 'config');
  const blocked = useRead(() => services.admin.blocked(), 'blocked');
  const apps = useRead(() => services.admin.apps(), 'apps');
  const most = server.serverInfo.maxUploadSize;
  return [
    h(Part, { key: 'general', title: 'General', read: config, what: 'The settings' }, (value) => h(General, { key: JSON.stringify([value.name, value.description, value.motd, value.welcome, value.admission]), services, saved: value, reload: config.reload })),
    h(Part, { key: 'pictures', title: 'Pictures', description: 'The server’s logo and banner.', read: config, what: 'The pictures' }, (value) => h('div', { style: fields },
      h(Picture, { services, label: 'Logo', url: value.logo, most, reload: config.reload, upload: services.admin.uploadLogo, remove: services.admin.deleteLogo }),
      h(Picture, { services, label: 'Banner', wide: true, url: value.banner, most, reload: config.reload, upload: services.admin.uploadBanner, remove: services.admin.deleteBanner }))),
    h(Part, { key: 'blocked', title: 'Blocked usernames', description: 'Nobody can take one of these names.', read: blocked, what: 'The names' }, (value) => h(Blocked, { key: value.join('\n'), services, saved: value, reload: blocked.reload })),
    h(Part, { key: 'apps', title: 'Connected apps', description: 'Programs people sign in to with their Chat account.', read: apps, what: 'The apps' }, (value) => h(Apps, { services, list: value, reload: apps.reload })),
  ];
}

function Neighbourhood({ services }) {
  const read = useRead(() => services.admin.neighbours(), 'neighbours');
  return h(Part, { title: 'Neighbours', description: 'Other Chat servers that this one recommends to its visitors.', read, what: 'The neighbours' }, (list) => h(Neighbours, { services, list, reload: read.reload }));
}

export function ServerPage({ server, services, access }) {
  return h('div', { style: { maxWidth: 640, padding: '18px 16px 32px', display: 'flex', flexDirection: 'column', gap: 30 } },
    access.manageServer ? h(Manage, { server, services }) : null,
    access.manageNeighbours ? h(Neighbourhood, { services }) : null);
}
