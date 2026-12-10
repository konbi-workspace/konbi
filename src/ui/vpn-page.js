// The VPN app: my devices, adding one (its code and file), and for administrators everyone's.
import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, EmptyState, Field, Input, ListRow, Loading, Page, PageHeader, SettingRow, Switch, ToolbarButton, Icon } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { vpnClient } from '../lib/vpn.js';
import { bytes, dateTime, fileName, qrBlob } from '../lib/format.js';

const ADD_ERRORS = { 'name taken': 'add.taken', 'too many devices': 'add.many', 'not ready yet': 'add.wait' };

function Setup({ api, device, setup, onClose }) {
  const t = api.i18n.t;
  const [image, setImage] = useState(null);
  useEffect(() => {
    const url = URL.createObjectURL(qrBlob(setup.qr));
    setImage(url);
    return () => URL.revokeObjectURL(url);
  }, [setup.qr]);
  const download = () => api.ui.downloadFile({ content: setup.config, filename: fileName(device), contentType: 'application/octet-stream' });
  return h(Card, { title: t('setup.title', { name: device }), actions: h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: onClose }) },
    h('div', { 'data-testid': 'setup', style: { display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' } },
      image ? h('img', { src: image, alt: t('setup.qr'), width: 240, height: 240, style: { background: '#fff', padding: 8, borderRadius: 8, imageRendering: 'pixelated', maxWidth: '100%', height: 'auto' } }) : null,
      h('div', { style: { flex: '1 1 240px', display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14 } },
        h('div', null, t('setup.install')),
        h('div', null, t('setup.scan')),
        h('div', null, t('setup.file')),
        h('div', null, h(Button, { variant: 'secondary', icon: 'download', onClick: () => void download(), 'data-testid': 'download' }, t('setup.download'))),
        h(Alert, { tone: 'warning' }, t('setup.once')))));
}

/** Ad blocking: the person's own choice; administrators also keep the sites never blocked. */
function Ads({ api, adblock, onChoose, onAllow, onDisallow }) {
  const t = api.i18n.t;
  const [site, setSite] = useState('');
  const add = async (e) => {
    e.preventDefault();
    if (site.trim() && await onAllow(site.trim())) setSite('');
  };
  const count = new Intl.NumberFormat(api.i18n.locale || undefined);
  return h(Card, { title: t('ads.title') },
    h('div', { 'data-testid': 'ads' },
      h(SettingRow, { label: t('ads.block'), description: t('ads.hint') },
        h(Switch, { checked: adblock.on, onChange: (on) => void onChoose(on), label: t('ads.block') })),
      h('div', { style: { fontSize: 12, color: 'var(--color-muted-foreground)', paddingTop: 8 } },
        t('ads.counts', { blocked: count.format(adblock.blocked), queries: count.format(adblock.queries) })),
      adblock.allowed ? h('div', { style: { marginTop: 16, display: 'flex', flexDirection: 'column', gap: 8 } },
        h('form', { onSubmit: add, style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' } },
          h('div', { style: { flex: '1 1 220px' } }, h(Field, { label: t('ads.allowed'), hint: t('ads.allowedHint') },
            h(Input, { value: site, placeholder: 'example.com', onChange: (e) => setSite(e.target.value), 'data-testid': 'site' }))),
          h(Button, { type: 'submit', variant: 'secondary', icon: 'plus', disabled: !site.trim() }, t('add.submit'))),
        adblock.allowed.length ? h('div', { role: 'list' }, adblock.allowed.map((d) => h(ListRow, {
          key: d, title: d, icon: h(Icon, { name: 'world' }),
          actions: h(ToolbarButton, { icon: 'trash', label: t('device.remove'), compact: true, onClick: () => void onDisallow(d) }),
        }))) : null) : null));
}

export function VpnPage({ active = true }) {
  const api = getApi();
  const t = api.i18n.t;
  const locale = api.i18n.locale || undefined;
  const holder = useRef(null);
  if (!holder.current) holder.current = vpnClient(api);
  const vpn = holder.current;
  const [mine, setMine] = useState(null);
  const [all, setAll] = useState(null);
  const [failed, setFailed] = useState(null);
  const [naming, setNaming] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [shown, setShown] = useState(null);

  const load = useCallback(async () => {
    try {
      const next = await vpn.mine();
      setMine(next);
      setAll(next.admin ? await vpn.everyone() : null);
      setFailed(null);
    } catch (e) {
      setFailed(e.status === 403 ? 'app.none' : 'app.unreachable');
    }
  }, [vpn]);
  // Again on every return to the app: "last connected" moves, and devices come and go.
  useEffect(() => { if (active) void load(); else setShown(null); }, [active, load]);

  const add = async (e) => {
    e.preventDefault();
    const name = naming?.trim();
    if (!name || busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = await vpn.add(name);
      setShown({ id: made.id, name, setup: made });
      setNaming(null);
      await load();
    } catch (err) {
      setError(t(ADD_ERRORS[err.code] || 'add.failed', { count: mine?.max }));
    } finally {
      setBusy(false);
    }
  };

  const show = async (device) => {
    setError(null);
    try { setShown({ id: device.id, name: device.name, setup: await vpn.setup(device.id) }); } catch { setError(t('app.unreachable')); }
  };

  const remove = async (device) => {
    const ok = await api.ui.confirm({ title: t('remove.title', { name: device.name }), message: t('remove.text'), confirmLabel: t('device.remove'), cancelLabel: t('common.cancel'), danger: true });
    if (!ok) return;
    setError(null);
    try { await vpn.remove(device.id); } catch { setError(t('remove.failed')); }
    if (shown?.id === device.id) setShown(null);
    await load();
  };

  /** One change to advertising, then what the server says now. */
  const change = async (work, message) => {
    setError(null);
    try { await work(); } catch { setError(t(message)); await load(); return false; }
    await load();
    return true;
  };

  const row = (device, mineToo) => {
    const state = device.disabled ? t('device.disabled') : device.lastSeen ? t('device.seen', { date: dateTime(device.lastSeen, locale) }) : t('device.never');
    const data = device.lastSeen ? t('device.data', { down: bytes(device.received, locale), up: bytes(device.sent, locale) }) : null;
    return h(ListRow, {
      key: device.id, title: device.owner ? `${device.name} · ${device.owner}` : device.name, subtitle: [state, data].filter(Boolean).join(' · '),
      icon: h(Icon, { name: 'device-mobile' }),
      actions: h('div', { style: { display: 'flex', gap: 4 } },
        mineToo ? h(ToolbarButton, { icon: 'qrcode', label: t('device.show'), compact: true, onClick: () => void show(device) }) : null,
        h(ToolbarButton, { icon: 'trash', label: t('device.remove'), compact: true, danger: true, onClick: () => void remove(device) })),
    });
  };

  if (failed) return h(Page, null, h(EmptyState, { icon: 'world', title: t(failed) }));
  if (!mine) return h(Page, null, h(Loading, { label: t('app.loading') }));

  const addButton = naming === null ? h(Button, { icon: 'plus', onClick: () => { setNaming(''); setError(null); setShown(null); }, 'data-testid': 'add' }, t('add.button')) : null;
  return h(Page, null,
    h(PageHeader, { title: t('page.title'), description: t('page.intro'), icon: 'world', actions: addButton }),
    error ? h(Alert, { tone: 'danger' }, error) : null,
    naming === null ? null : h(Card, { title: t('add.button') },
      h('form', { onSubmit: add, style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' } },
        h('div', { style: { flex: '1 1 220px' } }, h(Field, { label: t('add.name') },
          h(Input, { value: naming, autoFocus: true, maxLength: 40, placeholder: t('add.placeholder'), onChange: (e) => setNaming(e.target.value), 'data-testid': 'name' }))),
        h(Button, { type: 'submit', busy, disabled: !naming.trim() }, t('add.submit')),
        h(Button, { variant: 'secondary', onClick: () => { setNaming(null); setError(null); } }, t('common.cancel')))),
    shown ? h(Setup, { key: shown.id, api, device: shown.name, setup: shown.setup, onClose: () => setShown(null) }) : null,
    h(Card, { title: t('list.title'), padded: false },
      mine.devices.length
        ? h('div', { role: 'list' }, mine.devices.map((d) => row(d, true)))
        : h(EmptyState, { icon: 'device-mobile', title: t('list.empty'), description: t('list.emptyText'), compact: true })),
    mine.adblock ? h(Ads, {
      api, adblock: mine.adblock,
      onChoose: (on) => change(() => vpn.adblock(on), 'ads.failed'),
      onAllow: (site) => change(() => vpn.allow(site), 'ads.badSite'),
      onDisallow: (site) => change(() => vpn.disallow(site), 'ads.failed'),
    }) : null,
    all ? h(Card, { title: t('all.title'), padded: false },
      all.length
        ? h('div', { role: 'list' }, all.map((d) => row(d, false)))
        : h(EmptyState, { icon: 'users', title: t('all.empty'), compact: true })) : null);
}
