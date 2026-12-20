// How the last backup went, where it goes, when, and what is in it: one's own data (Settings), or
// the whole server's (Home > Administration).
import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, EmptyState, Field, Input, Loading, Page, PageHeader, SettingRow, Switch, ToolbarButton } from '@plugin-host/ui';
import { ShellBar } from '../lib/shell-header.js';
import { getApi } from '../lib/host.js';
import { backupsClient } from '../lib/backups.js';
import { dateTime, localTime, utcTime } from '../lib/format.js';
import { DestinationForm } from './destination.js';
import { History } from './history.js';

const muted = { fontSize: 13, color: 'var(--color-muted-foreground)' };

function Schedule({ api, schedule, onSave }) {
  const t = api.i18n.t;
  const start = () => ({ time: localTime(schedule.hour, schedule.minute), enabled: schedule.enabled, daily: String(schedule.daily), weekly: String(schedule.weekly), monthly: String(schedule.monthly) });
  const [value, setValue] = useState(start);
  const [saved, setSaved] = useState(false);
  useEffect(() => { setValue(start()); }, [schedule.hour, schedule.minute, schedule.enabled, schedule.daily, schedule.weekly, schedule.monthly]);
  const set = (name, next) => { setValue((v) => ({ ...v, [name]: next })); setSaved(false); };
  const number = (name) => h('div', { style: { flex: '1 1 100px' } }, h(Field, { label: t(`when.${name}`) },
    h(Input, { type: 'number', min: name === 'daily' ? 1 : 0, value: value[name], onChange: (e) => set(name, e.target.value), 'data-testid': name })));
  const submit = async (e) => {
    e.preventDefault();
    const at = utcTime(value.time);
    if (!at) return;
    setSaved(await onSave({ ...at, enabled: value.enabled, daily: Number(value.daily), weekly: Number(value.weekly), monthly: Number(value.monthly) }));
  };
  return h(Card, { title: t('when.title') },
    h('form', { onSubmit: submit, style: { display: 'flex', flexDirection: 'column', gap: 12 } },
      h(SettingRow, { label: t('when.enabled'), description: t('when.hint') }, h(Switch, { checked: value.enabled, onChange: (on) => set('enabled', on), label: t('when.enabled') })),
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
        h('div', { style: { flex: '1 1 120px' } }, h(Field, { label: t('when.time') }, h(Input, { type: 'time', value: value.time, onChange: (e) => set('time', e.target.value), 'data-testid': 'time' }))),
        number('daily'), number('weekly'), number('monthly')),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 12 } },
        h(Button, { type: 'submit', variant: 'secondary' }, t('when.save')),
        saved ? h('span', { style: muted, role: 'status' }, t('when.saved')) : null)));
}

export function BackupsPage({ active = true, server = false }) {
  return h(ScopeView, { scope: server ? 'server' : 'mine', active });
}

function ScopeView({ scope, active }) {
  const api = getApi();
  const t = api.i18n.t;
  const locale = api.i18n.locale || undefined;
  const holder = useRef(null);
  if (!holder.current) holder.current = backupsClient(api, scope);
  const client = holder.current;
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState(null);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    try { setData(await client.overview()); setFailed(null); } catch (e) { setFailed(e.status === 403 ? 'app.none' : 'app.unreachable'); }
  }, [client]);
  useEffect(() => { if (active) void load(); }, [active, load]);
  // While one runs, look again until it ends.
  const running = Boolean(data?.running) || data?.status === 'in_progress' || starting;
  useEffect(() => {
    if (!running || !active) return undefined;
    const timer = setInterval(() => { void load().then(() => setStarting(false)); }, 5000);
    return () => clearInterval(timer);
  }, [running, active, load]);

  const run = async () => {
    setError(null);
    setStarting(true);
    try { await client.run(); } catch (e) { setStarting(false); setError(t(e.code === 'nothing prepared' ? 'run.nothing' : 'run.failed')); }
    await load();
  };

  const recovery = async () => {
    setError(null);
    try {
      const key = await client.recoveryKey();
      await api.ui.downloadFile({ content: `${key}\n`, filename: scope === 'server' ? 'konbi-server-recovery-key.txt' : 'konbi-backup-recovery-key.txt', contentType: 'text/plain' });
      await load();
    } catch { setError(t('key.failed')); }
  };

  const save = async (value) => {
    setError(null);
    try { await client.schedule(value); await load(); return true; } catch { setError(t('when.failed')); return false; }
  };

  if (failed) return h(Page, null, h(EmptyState, { icon: 'database', title: t(failed) }));
  if (!data) return h(Page, null, h(Loading, { label: t('app.loading') }));

  const { destination, prepared } = data;
  const mine = scope === 'mine';
  const state = running ? t(`status.${data.running === 'queued' ? 'queued' : data.running === 'reading' ? 'reading' : 'running'}`) : data.lastAt ? t(`status.${data.status === 'success' ? 'ok' : data.status === 'warning' ? 'warning' : 'error'}`, { date: dateTime(data.lastAt, locale) }) : t('status.never');
  const phone = typeof window !== 'undefined' && window.innerWidth < 760;
  const runNow = destination ? h(Button, { icon: 'player-play', busy: running, onClick: () => void run(), 'data-testid': 'run' }, t('run.now')) : null;
  // The server's page has the one header of an app (konbi's interface guide); Settings has its own.
  const header = mine
    ? h(PageHeader, { title: t('page.title'), description: t('page.mine'), icon: 'database', actions: runNow })
    : h(ShellBar, { on: phone, title: t('tile.server'), bar: 'div', barProps: { style: { display: 'flex', alignItems: 'center', gap: 12, height: 56, flex: 'none', padding: '0 16px', boxSizing: 'border-box', borderBottom: '1px solid var(--color-border)' } },
        actions: destination ? h(ToolbarButton, { icon: 'player-play', label: t('run.now'), busy: running, onClick: () => void run() }) : null },
      h('h1', { style: { font: 'inherit', fontWeight: 600, fontSize: 16, margin: 0, flex: 1, minWidth: 0 } }, t('page.serverTitle')), runNow);
  const page = h(Page, null,
    mine ? header : h('p', { style: muted }, t('page.server')),
    error ? h(Alert, { tone: 'danger' }, error) : null,
    data.missed?.length ? h(Alert, { tone: 'warning' }, t('missed', { parts: data.missed.map((m) => t(`part.${m}`)).join(', ') })) : null,
    destination && !data.recoverySaved ? h(Alert, { tone: 'warning', action: h(Button, { size: 'sm', onClick: () => void recovery() }, t('key.download')) }, t('key.needed')) : null,
    !mine && prepared && !prepared.ok ? h(Alert, { tone: 'danger' }, t('prepared.failed')) : null,
    !mine && !prepared ? h(Alert, { tone: 'warning' }, t('prepared.none')) : null,
    data.lastAt && data.status !== 'success' && data.error ? h(Alert, { tone: 'danger' }, data.error) : null,
    destination && !destination.healthy ? h(Alert, { tone: 'danger' }, t('dest.unhealthy')) : null,
    editing ? h(DestinationForm, { api, client, onCancel: () => setEditing(false), onDone: () => { setEditing(false); void load(); } }) : null,
    destination
      ? h(Card, { title: t('status.title') },
        h(SettingRow, { label: state, description: data.nextAt ? t('status.next', { date: dateTime(data.nextAt, locale) }) : t('status.paused') }),
        prepared?.at ? h(SettingRow, { label: t('status.prepared', { date: dateTime(prepared.at, locale) }), description: t('status.preparedHint') }) : null,
        h(SettingRow, { label: destination.where, description: t('status.destination') },
          h(Button, { variant: 'secondary', size: 'sm', onClick: () => setEditing(true) }, t('dest.change'))),
        data.recoverySaved ? h(SettingRow, { label: t('key.title'), description: t('key.hint') }, h(Button, { variant: 'secondary', size: 'sm', onClick: () => void recovery() }, t('key.download'))) : null)
      : (editing ? null : h(EmptyState, { icon: 'database', title: t('dest.none'), description: t(mine ? 'dest.noneMine' : 'dest.noneText'), actions: h(Button, { onClick: () => setEditing(true), 'data-testid': 'add' }, t('dest.add')) })),
    data.schedule ? h(Schedule, { api, schedule: data.schedule, onSave: save }) : null,
    destination ? h(History, { api, client, snapshots: data.snapshots }) : null);
  return mine ? page : h('div', null, header, page);
}
