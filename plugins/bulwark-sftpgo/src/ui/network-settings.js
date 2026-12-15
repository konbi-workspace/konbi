// Settings > Drive: my network folders (SPEC F23).

import { createElement as h, useEffect, useState } from 'react';
import { Alert, Button, EmptyState, Field, Icon, Input, List, ListRow, Loading, Row, RowAction, Segmented, Stack, Text, Textarea } from '@plugin-host/ui';
import { projectsClient } from '../lib/projects.js';
import { reasonText } from '../lib/mounts.js';

const EMPTY = { name: '', host: '', port: '22', username: '', auth: 'password', password: '', key: '', passphrase: '', remote: '/' };

export function NetworkSettings({ api }) {
  const t = api.i18n.t;
  const [service, setService] = useState(undefined);
  const [list, setList] = useState(null);
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);                // {tone, text, keys?}

  const load = (s) => s.mounts().then(setList, () => { setList([]); setMsg({ tone: 'danger', text: t('network.error.load') }); });
  useEffect(() => { projectsClient(api).then((s) => { setService(s); if (s) void load(s); }, () => setService(null)); }, []);

  if (service === undefined) return h(Loading, null);
  if (!service) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'warning' }, t('network.unavailable')));

  const set = (change) => { setF({ ...f, ...change }); setMsg(null); };
  const ready = f.name.trim() && f.host.trim() && f.username.trim() && (f.auth === 'password' ? f.password : f.key.trim());

  const add = async (e) => {
    e?.preventDefault();
    if (!ready || busy) return;
    setBusy(true); setMsg(null);
    const secret = f.auth === 'password' ? { password: f.password } : { private_key: f.key, passphrase: f.passphrase };
    try {
      const done = await service.addMount({ name: f.name.trim(), host: f.host.trim(), port: Number(f.port) || 22, username: f.username.trim(), remote: f.remote.trim() || '/', ...secret });
      if (done.error) setMsg({ tone: 'danger', text: reasonText(t, done.error) });
      else {
        setF(EMPTY);
        setMsg({ tone: 'success', text: t('network.added', { name: done.path.slice(1) }), keys: done.fingerprints });
        await load(service);
      }
    } catch { setMsg({ tone: 'danger', text: t('network.error.other') }); }
    finally { setBusy(false); }
  };

  const remove = async (m) => {
    const ok = await api.ui.confirm({
      title: t('network.removeTitle', { name: m.name }), message: t('network.removeText'),
      confirmLabel: t('network.remove'), cancelLabel: t('common.cancel'), danger: true,
    });
    if (!ok) return;
    setBusy(true); setMsg(null);
    try {
      if (!(await service.removeMount(m.id))) setMsg({ tone: 'danger', text: t('network.error.other') });
      await load(service);
    } catch { setMsg({ tone: 'danger', text: t('network.error.other') }); }
    finally { setBusy(false); }
  };

  const input = (key, extra = {}) => h(Input, { value: f[key], onChange: (e) => set({ [key]: e.target.value }), autoComplete: 'off', spellCheck: false, ...extra });
  const heading = (text) => h('h2', { style: { font: 'inherit', fontWeight: 600, fontSize: 18, margin: 0 } }, text);

  return h('div', { style: { maxWidth: 560, padding: '16px 4px' } },
    h(Stack, { gap: 4 },
      heading(t('network.title')),
      h(Text, { tone: 'muted' }, t('network.intro')),
      list === null ? h(Loading, null)
        : list.length === 0 ? h(EmptyState, { icon: 'server', compact: true, title: t('network.none') })
        : h(List, { label: t('network.title') }, list.map((m) => h(ListRow, {
          key: m.id, title: m.name, folder: true,
          icon: h(Icon, { name: 'server' }),
          subtitle: m.removable ? `${m.username}@${m.host}:${m.port} · ${m.remote}` : t('network.byAdmin'),
          actions: m.removable ? h(RowAction, { icon: 'trash', label: t('network.removeOne', { name: m.name }), danger: true, onClick: () => { if (!busy) void remove(m); } }) : null,
        }))),
      msg ? h(Alert, { tone: msg.tone }, h('div', null, msg.text,
        msg.keys ? h('div', { style: { marginTop: 6, fontSize: 12, wordBreak: 'break-all' } }, t('network.keys'), msg.keys.map((k) => h('div', { key: k }, k))) : null)) : null,
      h('form', { onSubmit: add },
        h(Stack, null,
          heading(t('network.add')),
          h(Field, { label: t('network.name'), hint: t('network.nameHint') }, input('name', { maxLength: 60 })),
          h(Row, { fill: true, align: 'start' },
            h(Field, { label: t('network.host') }, input('host', { placeholder: 'sftp.example.com' })),
            h(Field, { label: t('network.port') }, input('port', { inputMode: 'numeric', maxLength: 5 }))),
          h(Field, { label: t('network.username') }, input('username')),
          h(Segmented, { label: t('network.auth'), value: f.auth, onChange: (auth) => set({ auth }), options: [{ value: 'password', label: t('network.password') }, { value: 'key', label: t('network.key') }] }),
          f.auth === 'password'
            ? h(Field, { label: t('network.password') }, input('password', { type: 'password', autoComplete: 'new-password' }))
            : h(Stack, null,
              h(Field, { label: t('network.key'), hint: t('network.keyHint') }, h(Textarea, { rows: 6, value: f.key, spellCheck: false, onChange: (e) => set({ key: e.target.value }) })),
              h(Field, { label: t('network.passphrase') }, input('passphrase', { type: 'password', autoComplete: 'new-password' }))),
          h(Field, { label: t('network.remote'), hint: t('network.remoteHint') }, input('remote')),
          h(Text, { tone: 'muted', size: 'xs' }, t('network.privacy')),
          h('div', null, h(Button, { type: 'submit', icon: 'plus', disabled: !ready || busy }, busy ? t('network.adding') : t('network.addButton')))))));
}
