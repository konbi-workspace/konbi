// "Sync" (Drive, SPEC F33): this server's ID and address, my devices, my synced folders.
// Syncthing does the work; this page only shows it. No QR code and no link to Syncthing's page.

import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useState } from 'react';
import { Alert, Badge, Button, Field, Icon, Input, List, ListRow, Loading, Row, RowAction, Stack, Text, Toolbar, ToolbarSpacer } from '@plugin-host/ui';
import { chooseFolder } from './selection.js';
import { projectsClient } from '../lib/projects.js';
import { forgetSyncedPaths, reasonText, tidyId, useSync } from '../lib/sync.js';
import { CopyField } from './copy-field.js';
import { QrCode } from './qr-code.js';

const POLL = 5000;
const box = { border: '1px solid var(--color-border)', borderRadius: 10, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 };
const Step = ({ n, title, children }) => h('div', { style: box, 'data-testid': `sync-step-${n}` },
  h(Text, { weight: 'semibold' }, `${n}. ${title}`), ...[].concat(children));
const heading = (text) => h('h2', { style: { font: 'inherit', fontWeight: 600, fontSize: 18, margin: 0 } }, text);

export function SyncView({ api, lead, reloadKey, onChanged }) {
  const t = api.i18n.t;
  const { available, state, reload } = useSync(api, reloadKey, { poll: POLL });
  const [f, setF] = useState({ id: '', name: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const act = async (call, done) => {
    if (busy) return;
    setBusy(true); setMsg(null);
    try {
      const service = await projectsClient(api);
      const out = await call(service);
      if (out?.error) setMsg({ tone: 'danger', text: reasonText(t, out.error) });
      else { if (done) done(); reload(); forgetSyncedPaths(); onChanged?.(); }
    } catch { setMsg({ tone: 'danger', text: t('sync.error.other') }); }
    finally { setBusy(false); }
  };

  const take = async (offer) => {
    const parent = await chooseFolder(api, 'syncin', [{ name: offer.label }], '/');
    if (parent) void act((service) => service.acceptSyncOffer(offer.id, parent), () => api.toast.success(t('sync.taken', { name: offer.label })));
  };
  const look = () => void act((service) => service.lookForDevice());
  const accept = (c) => void act((service) => service.addSyncDevice(c.id, c.name || t('sync.newDevice')));
  const addDevice = (e) => {
    e?.preventDefault();
    void act((s) => s.addSyncDevice(tidyId(f.id), f.name.trim()), () => setF({ id: '', name: '' }));
  };
  const removeDevice = async (d) => {
    const ok = await api.ui.confirm({ title: t('sync.removeDeviceTitle', { name: d.name }), message: t('sync.removeDeviceText'),
      confirmLabel: t('sync.remove'), cancelLabel: t('common.cancel'), danger: true });
    if (ok) void act((s) => s.removeSyncDevice(d.id));
  };
  const stop = async (folder) => {
    const ok = await api.ui.confirm({ title: t('sync.stopTitle', { name: folder.path.split('/').pop() }), message: t('sync.stopText'),
      confirmLabel: t('sync.stop'), cancelLabel: t('common.cancel'), danger: true });
    if (ok) void act((s) => s.removeSyncFolder(folder.id));
  };

  const body = available === null ? h(Loading, null)
    : !available ? h(Alert, { tone: 'warning' }, t('sync.unavailable'))
    : h(Stack, { gap: 4 },
      h(Alert, { tone: 'info' }, t('sync.betaNote')),
      h(Text, { tone: 'muted' }, t('sync.intro')),
      msg ? h(Alert, { tone: msg.tone }, msg.text) : null,
      h(Stack, null,
        heading(t('sync.devices')),
        state.devices.length === 0 ? h(Text, { tone: 'muted' }, t('sync.noDevices'))
          : h(List, { label: t('sync.devices') }, state.devices.map((d) => h(ListRow, {
            key: d.id, title: d.name, icon: h(Icon, { name: 'device-laptop' }),
            subtitle: d.connected ? t('sync.connected') : t('sync.notConnected'),
            actions: h(RowAction, { icon: 'trash', label: t('sync.removeDevice', { name: d.name }), danger: true, onClick: () => { if (!busy) void removeDevice(d); } }),
          })))),
      state.devices.length >= state.max_devices ? h(Text, { tone: 'muted', size: 'sm' }, t('sync.maxDevices', { n: state.max_devices }))
        : h(Stack, null,
          heading(t('sync.addDevice')),
          h(Step, { n: 1, title: t('sync.step1') }, h(Text, { tone: 'muted', size: 'sm' }, t('sync.step1Text'))),
          h(Step, { n: 2, title: t('sync.step2') },
            h(Text, { tone: 'muted', size: 'sm' }, t('sync.step2Text')),
            h(CopyField, { api, label: t('sync.serverId'), value: state.id }),
            h(QrCode, { text: state.id, label: t('sync.qr') }),
            h(Text, { tone: 'muted', size: 'sm' }, t('sync.qrHint')),
            h(Alert, { tone: 'warning' }, t('sync.addressWarning')),
            h(CopyField, { api, label: t('sync.serverAddress'), hint: t('sync.addressHint'), value: state.address || '' })),
          h(Step, { n: 3, title: t('sync.step3') },
            state.looking
              ? h(Stack, null,
                h(Text, { tone: 'muted', size: 'sm' }, t('sync.looking')),
                state.candidates.length === 0
                  ? h('div', { 'data-testid': 'sync-nothing' }, h(Alert, { tone: 'info' }, t(state.looked_for >= 120 ? 'sync.nothingYetLong' : 'sync.nothingYet', { n: Math.max(1, Math.floor((state.looked_for || 0) / 60)) })))
                  : null,
                ...state.candidates.map((c) => h(ListRow, {
                  key: c.id, title: c.name || t('sync.newDevice'), icon: h(Icon, { name: 'device-laptop' }),
                  subtitle: t('sync.candidateId', { start: c.id.slice(0, 7) }),
                  actions: h(Button, { size: 'sm', icon: 'plus', disabled: busy, onClick: () => accept(c), 'data-testid': 'sync-accept' }, t('sync.accept')),
                })))
              : h('div', null, h(Button, { variant: 'secondary', icon: 'search', disabled: busy, onClick: look, 'data-testid': 'sync-look' }, t('sync.look')))),
          h(Step, { n: 4, title: t('sync.step4') }, h(Text, { tone: 'muted', size: 'sm' }, t('sync.step4Text'))),
          h(Text, { tone: 'muted', size: 'sm' }, t('sync.orById')),
          h('form', { onSubmit: addDevice },
            h(Stack, null,
              h(Field, { label: t('sync.deviceName'), hint: t('sync.deviceNameHint') }, h(Input, { value: f.name, maxLength: 60, autoComplete: 'off', onChange: (e) => setF({ ...f, name: e.target.value }) })),
              h(Field, { label: t('sync.deviceId'), hint: t('sync.deviceIdHint') }, h(Input, { value: f.id, spellCheck: false, autoComplete: 'off', onChange: (e) => setF({ ...f, id: e.target.value }) })),
              h('div', null, h(Button, { type: 'submit', icon: 'plus', disabled: busy || !f.name.trim() || tidyId(f.id).length < 63 }, t('sync.addByIdButton')))))),
      state.offers?.length ? h(Stack, null,
        heading(t('sync.offers')),
        h(Text, { tone: 'muted', size: 'sm' }, t('sync.offersHint')),
        h(List, { label: t('sync.offers') }, state.offers.map((o) => h(ListRow, {
          key: o.id, title: o.label, folder: true, icon: h(Icon, { name: 'refresh' }),
          subtitle: t('sync.offeredBy', { device: o.device }),
          actions: h(Button, { size: 'sm', icon: 'folder', disabled: busy, onClick: () => void take(o), 'data-testid': 'sync-take' }, t('sync.take')),
        })))) : null,
      h(Stack, null,
        heading(t('sync.folders')),
        state.folders.length === 0 ? h(Text, { tone: 'muted' }, t('sync.noFolders'))
          : h(List, { label: t('sync.folders') }, state.folders.map((x) => h(ListRow, {
            key: x.id, title: x.path, folder: true, icon: h(Icon, { name: 'refresh' }),
            subtitle: [t(`sync.state.${x.state.replace(/ /g, '_')}`, { n: x.percent }), x.conflicts ? t('sync.conflicts', { n: x.conflicts }) : null].filter(Boolean).join(' · '),
            actions: h(RowAction, { icon: 'trash', label: t('sync.stopOne', { name: x.path }), danger: true, onClick: () => { if (!busy) void stop(x); } }),
          }))),
        h(Text, { tone: 'muted', size: 'sm' }, t('sync.foldersHint'))));

  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    h(ShellBar, { on: !!lead, title: t('sync.title'), note: t('sync.beta'), lead: 'menu', onMenu: lead?.props.onClick, bar: Toolbar, barProps: null }, lead, h(Text, { weight: 'semibold' }, t('sync.title')), h(Badge, { tone: 'warning' }, t('sync.beta')), h(ToolbarSpacer, null)),
    h('div', { 'data-testid': 'drive-sync', style: { flex: 1, overflowY: 'auto', padding: 16 } },
      h('div', { style: { maxWidth: 640 } }, body)));
}
