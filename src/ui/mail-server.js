// Home > Administration > Mail server: the settings of the mail server a small team needs,
// in the webmail's look (admin_mail.py in the stack talks to Stalwart). No Enterprise option.
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, EmptyState, Input, ListRow, Loading, Segmented, Select, SettingRow, Switch, Table, Tabs, Text } from '@plugin-host/ui';
import { adminService, errorText } from '../lib/service.js';
import { adminConsoles } from '../lib/admin.js';
import { BAN_COUNTS, BAN_DAYS, REJECT_SCORE, STRICTNESS, reportVerdict, soon, statusKey, strictnessOf, when } from '../lib/mail.js';
import { Header, Loaded, useLoad } from './parts.js';

export const SECTIONS = ['overview', 'queue', 'spam', 'security', 'reports'];
const ICONS = { overview: 'layout-dashboard', queue: 'send', spam: 'shield-alert', security: 'shield-lock', reports: 'file-text' };

/** "1 day", "7 days": no plural forms in the plugin's texts. */
const dayText = (t, n) => (n === 1 ? t('mail.day') : t('mail.days', { count: n }));

const wrap = { maxWidth: 880, padding: 16, display: 'flex', flexDirection: 'column', gap: 16, boxSizing: 'border-box' };

/** Runs a change, says so in a toast, and reloads what shows it. */
function useAct(api, after) {
  const [busy, setBusy] = useState(false);
  const act = async (fn, done) => {
    setBusy(true);
    try { await fn(); if (done) api.toast.success(done); await after?.(); return true; }
    catch (e) { api.toast.error(errorText(api.i18n.t, e)); return false; }
    finally { setBusy(false); }
  };
  return [busy, act];
}

function Tile({ label, value, tone }) {
  return h('div', { style: { flex: '1 1 150px', padding: 14, borderRadius: 12, border: '1px solid var(--color-border)', background: 'var(--color-card)' } },
    h('div', { style: { fontSize: 13, color: 'var(--color-muted-foreground)' } }, label),
    h('div', { style: { fontSize: 24, fontWeight: 600, marginTop: 4, color: tone === 'accent' ? 'var(--color-primary)' : 'inherit' } }, value));
}

function Overview({ api, svc, go }) {
  const t = api.i18n.t; const loc = api.i18n.getLocale?.();
  const state = useLoad(() => svc.mail(), [svc]);
  const [zone, setZone] = useState(null);
  const console_ = adminConsoles().find((c) => c.id === 'stalwart');
  return h(Loaded, { api, state }, (o) => h('div', { style: wrap },
    h(Text, { tone: 'muted' }, t('mail.overview.host', { host: o.hostname || '?' })),
    h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 12 } },
      h(Tile, { label: t('mail.overview.queue'), value: o.counts.queue, tone: o.counts.queue ? 'accent' : null }),
      h(Tile, { label: t('mail.overview.blocked'), value: o.counts.blocked }),
      h(Tile, { label: t('mail.overview.reports'), value: o.counts.reports })),
    ...o.domains.map((d) => h(Card, { key: d.id, title: d.name, actions: h(Button, { variant: 'secondary', size: 'sm', onClick: () => setZone(zone === d.id ? null : d.id) }, t(zone === d.id ? 'mail.domain.hideDns' : 'mail.domain.showDns')) },
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
        h(Badge, { tone: d.enabled ? 'success' : 'warning' }, t(d.enabled ? 'mail.domain.on' : 'mail.domain.off')),
        h(Badge, { tone: d.dns ? 'success' : 'neutral' }, t(d.dns ? 'mail.domain.dnsAuto' : 'mail.domain.dnsHand')),
        h(Badge, { tone: d.dkim ? 'success' : 'neutral' }, t(d.dkim ? 'mail.domain.dkimAuto' : 'mail.domain.dkimHand')),
        h(Badge, { tone: d.certificates ? 'success' : 'neutral' }, t(d.certificates ? 'mail.domain.certAuto' : 'mail.domain.certHand')),
        d.subAddressing ? h(Badge, { tone: 'neutral' }, t('mail.domain.plus')) : null),
      zone === d.id ? h('div', { style: { marginTop: 12 } },
        h(Text, { tone: 'muted' }, t(d.dns ? 'mail.domain.zoneAuto' : 'mail.domain.zoneHand')),
        h('pre', { style: { margin: '8px 0 0', padding: 12, borderRadius: 8, background: 'var(--color-muted)', fontSize: 12, overflowX: 'auto', whiteSpace: 'pre' } }, d.zone)) : null)),
    h(Card, { title: t('mail.certs.title') },
      o.certificates.length ? o.certificates.map((c, i) => h(ListRow, { key: i, title: c.names.join(', '), subtitle: `${c.issuer}`,
        icon: 'lock', actions: h(Badge, { tone: soon(c.expires) ? 'warning' : 'neutral' }, t('mail.certs.until', { date: when(loc, c.expires) })) }))
        : h(Text, { tone: 'muted' }, t('mail.certs.none'))),
    o.counts.queue ? h('div', null, h(Button, { variant: 'secondary', onClick: () => go('queue') }, t('mail.overview.seeQueue'))) : null,
    console_ ? h(Text, { tone: 'muted' }, t('mail.overview.console'), ' ', h('a', { href: console_.url, target: '_blank', rel: 'noopener noreferrer', style: { color: 'var(--color-primary)' } }, t('mail.overview.consoleLink'))) : null));
}

function Queue({ api, svc }) {
  const t = api.i18n.t; const loc = api.i18n.getLocale?.();
  const state = useLoad(() => svc.mailQueue(), [svc]);
  const [busy, act] = useAct(api, state.reload);
  const [asking, setAsking] = useState(null);
  return h(Loaded, { api, state }, (list) => h('div', { style: wrap },
    h(Text, { tone: 'muted' }, t('mail.queue.intro')),
    list.length === 0 ? h(EmptyState, { icon: 'send', title: t('mail.queue.empty') })
      : h('div', { role: 'list' }, list.map((m) => {
        const to = m.to.map((r) => r.address).join(', ');
        const lines = m.to.map((r) => `${t(statusKey(r.status))}${r.detail ? ` : ${r.detail}` : ''}`).join(' · ');
        const next = m.nextRetry ? t('mail.queue.next', { when: when(loc, m.nextRetry, true) }) : '';
        const actions = asking === m.id
          ? h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' } },
            h(Button, { variant: 'secondary', size: 'sm', disabled: busy, onClick: () => setAsking(null) }, t('mfa.cancel')),
            h(Button, { variant: 'destructive', size: 'sm', disabled: busy, onClick: () => act(() => svc.cancelMail(m.id), t('mail.queue.cancelled')).then(() => setAsking(null)) }, t('mail.queue.cancelConfirm')))
          : h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' } },
            h(Button, { variant: 'secondary', size: 'sm', disabled: busy, onClick: () => act(() => svc.retryMail(m.id), t('mail.queue.retried')) }, t('mail.queue.retry')),
            h(Button, { variant: 'secondary', size: 'sm', disabled: busy, onClick: () => setAsking(m.id) }, t('mail.queue.cancel')));
        return h(ListRow, { key: m.id, title: to || m.from, subtitle: asking === m.id ? t('mail.queue.cancelWhat') : [t('mail.queue.from', { from: m.from || '—' }), lines, next].filter(Boolean).join(' · '), icon: 'mail', actions });
      }))));
}

function Spam({ api, svc }) {
  const t = api.i18n.t;
  const state = useLoad(() => svc.spam(), [svc]);
  const [busy, act] = useAct(api, state.reload);
  const set = (patch) => act(() => svc.setSpam(patch), t('mail.saved'));
  return h(Loaded, { api, state }, (s) => h('div', { style: wrap },
    h(Card, null,
      h(SettingRow, { label: t('mail.spam.enabled'), description: t('mail.spam.enabledHint') }, h(Switch, { checked: s.enabled, disabled: busy, label: t('mail.spam.enabled'), onChange: (v) => set({ enabled: v }) })),
      h(SettingRow, { label: t('mail.spam.strictness'), description: t('mail.spam.strictnessHint', { score: s.spamScore }) },
        h(Segmented, { label: t('mail.spam.strictness'), value: strictnessOf(s.spamScore),
          options: STRICTNESS.map((x) => ({ value: x.id, label: t(`mail.spam.${x.id}`) })),
          onChange: (id) => { const x = STRICTNESS.find((y) => y.id === id); if (x && !busy) void set({ spamScore: x.score }); } })),
      h(SettingRow, { label: t('mail.spam.reject'), description: t('mail.spam.rejectHint', { score: REJECT_SCORE }) },
        h(Switch, { checked: s.rejectScore > 0, disabled: busy, label: t('mail.spam.reject'), onChange: (v) => set({ rejectScore: v ? REJECT_SCORE : 0 }) })),
      h(SettingRow, { label: t('mail.spam.greylist'), description: t('mail.spam.greylistHint') }, h(Switch, { checked: s.greylist, disabled: busy, label: t('mail.spam.greylist'), onChange: (v) => set({ greylist: v }) })),
      h(SettingRow, { label: t('mail.spam.trustContacts') }, h(Switch, { checked: s.trustContacts, disabled: busy, label: t('mail.spam.trustContacts'), onChange: (v) => set({ trustContacts: v }) })),
      h(SettingRow, { label: t('mail.spam.trustReplies') }, h(Switch, { checked: s.trustReplies, disabled: busy, label: t('mail.spam.trustReplies'), onChange: (v) => set({ trustReplies: v }) })),
      h(SettingRow, { label: t('mail.spam.learn'), description: t('mail.spam.learnHint') }, h(Switch, { checked: s.learn, disabled: busy, label: t('mail.spam.learn'), onChange: (v) => set({ learn: v }) }))),
    h('div', null, h(Button, { variant: 'secondary', disabled: busy, onClick: () => act(() => svc.updateRules(), t('mail.spam.rulesAsked')) }, t('mail.spam.rules'))),
    h(Text, { tone: 'muted' }, t('mail.spam.perPerson'))));
}

function AddressList({ api, title, intro, items, empty, onRemove, onAdd, withDays, busy }) {
  const t = api.i18n.t; const loc = api.i18n.getLocale?.();
  const [text, setText] = useState('');
  const [days, setDays] = useState('0');
  const add = async () => { if (text.trim() && await onAdd(text.trim(), Number(days))) setText(''); };
  return h(Card, { title },
    intro ? h(Text, { tone: 'muted' }, intro) : null,
    items.length ? h('div', { role: 'list' }, items.map((b) => h(ListRow, { key: b.id, title: b.address, icon: 'ban',
      subtitle: b.reason ? [t(`mail.block.${b.reason}`), when(loc, b.since), b.until ? t('mail.block.until', { date: when(loc, b.until) }) : t('mail.block.forever')].join(' · ') : undefined,
      actions: h(Button, { variant: 'secondary', size: 'sm', disabled: busy, onClick: () => onRemove(b.id) }, t('mail.block.remove')) })))
      : h(Text, { tone: 'muted' }, empty),
    h('form', { onSubmit: (e) => { e.preventDefault(); void add(); }, style: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 } },
      h('div', { style: { flex: '1 1 200px' } }, h(Input, { value: text, onChange: (e) => setText(e.target.value), placeholder: t('mail.block.placeholder'), 'aria-label': t('mail.block.placeholder'), maxLength: 50 })),
      withDays ? h(Select, { value: days, onChange: setDays, 'aria-label': t('mail.block.for'), options: [{ value: '0', label: t('mail.block.forever') }, ...[1, 7, 30].map((d) => ({ value: String(d), label: dayText(t, d) }))] }) : null,
      h(Button, { type: 'submit', disabled: busy || !text.trim() }, t('mail.block.add'))));
}

function Security({ api, svc }) {
  const t = api.i18n.t;
  const state = useLoad(() => svc.security(), [svc]);
  const [busy, act] = useAct(api, state.reload);
  const count = (n) => (n ? t('mail.security.perDay', { count: n }) : t('mail.security.never'));
  const choose = (key, value) => h(Select, { value: String(value), disabled: busy, 'aria-label': t(`mail.security.${key}`),
    options: [...new Set([...BAN_COUNTS, value])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: count(n) })),
    onChange: (v) => act(() => svc.setSecurity({ [key]: Number(v) }), t('mail.saved')) });
  return h(Loaded, { api, state }, (s) => h('div', { style: wrap },
    h(Card, { title: t('mail.security.auto') },
      h(SettingRow, { label: t('mail.security.auth'), description: t('mail.security.authHint') }, choose('auth', s.bans.auth)),
      h(SettingRow, { label: t('mail.security.abuse'), description: t('mail.security.abuseHint') }, choose('abuse', s.bans.abuse)),
      h(SettingRow, { label: t('mail.security.scan'), description: t('mail.security.scanHint') }, choose('scan', s.bans.scan)),
      h(SettingRow, { label: t('mail.security.banDays') }, h(Select, { value: String(s.banDays), disabled: busy, 'aria-label': t('mail.security.banDays'),
        options: [...new Set([...BAN_DAYS, s.banDays])].map((d) => ({ value: String(d), label: d ? dayText(t, d) : t('mail.block.forever') })),
        onChange: (v) => act(() => svc.setSecurity({ banDays: Number(v) }), t('mail.saved')) }))),
    h(AddressList, { api, busy, withDays: true, title: t('mail.blocked.title'), intro: t('mail.blocked.intro'), items: s.blocked, empty: t('mail.blocked.empty'),
      onRemove: (id) => act(() => svc.unblock(id), t('mail.blocked.removed')),
      onAdd: (address, days) => act(() => svc.block(address, days), t('mail.blocked.added')) }),
    h(AddressList, { api, busy, title: t('mail.allowed.title'), intro: t('mail.allowed.intro'), items: s.allowed, empty: t('mail.allowed.empty'),
      onRemove: (id) => act(() => svc.unallow(id), t('mail.allowed.removed')),
      onAdd: (address) => act(() => svc.allow(address), t('mail.allowed.added')) })));
}

function Reports({ api, svc }) {
  const t = api.i18n.t; const loc = api.i18n.getLocale?.();
  const state = useLoad(() => svc.mailReports(), [svc]);
  return h(Loaded, { api, state }, (list) => h('div', { style: wrap },
    h(Text, { tone: 'muted' }, t('mail.reports.intro')),
    list.length === 0 ? h(EmptyState, { icon: 'file-text', title: t('mail.reports.empty') })
      : h(Table, { label: t('mail.section.reports'), columns: [
        { key: 'date', label: t('mail.reports.date') },
        { key: 'from', label: t('mail.reports.from') },
        { key: 'kind', label: t('mail.reports.kind'), hideNarrow: true },
        { key: 'messages', label: t('mail.reports.messages'), align: 'end' },
        { key: 'verdict', label: t('mail.reports.verdict') }],
      rows: list.map((r) => ({ key: r.id, date: when(loc, r.start || r.received), from: r.from || '—', kind: t(`mail.reports.${r.kind}`), messages: r.messages,
        verdict: h(Badge, { tone: { ok: 'success', failed: 'warning', none: 'neutral' }[reportVerdict(r)] }, reportVerdict(r) === 'failed' ? t('mail.reports.failed', { count: r.failed }) : t(`mail.reports.${reportVerdict(r)}`)) })) })));
}

export const VIEWS = { overview: Overview, queue: Queue, spam: Spam, security: Security, reports: Reports };

function Nav({ api, value, onChange }) {
  const t = api.i18n.t;
  return h('nav', { 'aria-label': t('mail.title'), style: { width: 220, flex: 'none', padding: 8, borderInlineEnd: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: 2, boxSizing: 'border-box' } },
    SECTIONS.map((id) => h('button', { key: id, type: 'button', 'aria-current': value === id ? 'page' : undefined, onClick: () => onChange(id),
      style: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 40, padding: '0 12px', border: 0, borderRadius: 10, cursor: 'pointer', font: 'inherit', fontSize: 14, textAlign: 'start',
        background: value === id ? 'var(--color-sidebar-accent, var(--color-accent))' : 'transparent', color: value === id ? 'var(--color-sidebar-accent-foreground, var(--color-accent-foreground))' : 'inherit', fontWeight: value === id ? 500 : 400 } },
    t(`mail.section.${id}`))));
}

export function MailServerPage({ api }) {
  const t = api.i18n.t;
  const [svc, setSvc] = useState(undefined);
  const [view, setView] = useState('overview');
  const [narrow, setNarrow] = useState(false);
  useEffect(() => { adminService(api).then(setSvc, () => setSvc(null)); }, []);
  useEffect(() => {
    const f = () => setNarrow(window.innerWidth < 760);
    f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f);
  }, []);
  if (svc === undefined) return h(Loading, { label: t('loading') });
  if (!svc) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'warning' }, t('unavailable')));
  const View = VIEWS[view];
  const body = h('div', { style: { flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto' } }, h(View, { key: view, api, svc, go: setView }));
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)' } },
    h(Header, { title: t('mail.title') }),
    narrow ? h(Tabs, { label: t('mail.title'), value: view, onChange: setView, tabs: SECTIONS.map((id) => ({ id, label: t(`mail.section.${id}`), icon: ICONS[id] })) }) : null,
    h('div', { style: { flex: 1, minHeight: 0, display: 'flex' } }, narrow ? null : h(Nav, { api, value: view, onChange: setView }), body));
}
