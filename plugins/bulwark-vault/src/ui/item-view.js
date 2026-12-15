// An item in the reading pane: secrets hidden until asked for, a copy button on every
// value, the one-time code with its countdown (SPEC 8).
import { createElement as h, useEffect, useState } from 'react';
import { Alert, DetailHeading, Icon, Text, ToolbarButton } from '@plugin-host/ui';
import { code, parseTotp } from '../model/totp.js';
import { webAddress } from '../model/list.js';
import { SECTION_FIELDS, TYPES } from '../model/items.js';
import { Coloured, MASK, copy } from './parts.js';
import { Files, History } from './files.js';

const SECRET = new Set(['password', 'code', 'number', 'ssn', 'passportNumber', 'licenseNumber']);

function Card({ title, children }) {
  return h('section', null,
    title ? h(DetailHeading, null, title) : null,
    h('div', { style: { border: '1px solid var(--color-border)', borderRadius: 10, overflow: 'hidden' } }, children));
}

/** One value: its label, the value (hidden when secret), and what can be done with it. */
function Value({ api, label, value, secret = false, open, testid, children }) {
  const t = api.i18n.t;
  const [shown, setShown] = useState(false);
  return h('div', { 'data-testid': testid, style: { display: 'flex', alignItems: 'center', gap: 4, padding: '8px 8px 8px 12px', borderBottom: '1px solid color-mix(in srgb, var(--color-border) 60%, transparent)', marginBottom: -1 } },
    h('div', { style: { flex: 1, minWidth: 0 } },
      h(Text, { tone: 'muted', size: 'xs' }, label),
      h('div', { style: { fontSize: 14, color: 'var(--color-foreground)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', minHeight: 20 } },
        children ?? (secret ? (shown ? h(Coloured, { value }) : MASK) : value))),
    secret ? h(ToolbarButton, { icon: shown ? 'eye-off' : 'eye', label: t(shown ? 'item.hide' : 'item.show', { name: label }), compact: true, onClick: () => setShown((v) => !v) }) : null,
    open ? h(ToolbarButton, { icon: 'external-link', label: t('item.open'), compact: true, onClick: () => void api.ui.openExternalUrl(open) }) : null,
    h(ToolbarButton, { icon: 'copy', label: t('item.copy', { name: label }), compact: true, onClick: () => void copy(api, value, { secret }) }));
}

function Code({ api, secret }) {
  const t = api.i18n.t;
  const key = parseTotp(secret);
  const [now, setNow] = useState(null);
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    const tick = () => code(key).then((c) => { if (live) setNow(c); }, () => {});
    tick();
    const id = setInterval(tick, 1000);
    return () => { live = false; clearInterval(id); };
  }, [secret]);
  if (!key) return h(Value, { api, label: t('field.totp'), value: secret, secret: true });
  const value = now?.code ?? '';
  const late = now && now.remaining <= 5;
  return h(Value, { api, label: t('field.otp'), value, testid: 'item-code' },
    h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 12 } },
      h('span', { style: { fontFamily: 'var(--font-mono, monospace)', fontSize: 18, letterSpacing: '.08em' } }, `${value.slice(0, value.length / 2)} ${value.slice(value.length / 2)}`),
      now ? h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: late ? 'var(--color-destructive)' : 'var(--color-muted-foreground)' } },
        h(Icon, { name: 'clock', size: 'xs' }), t('item.seconds', { count: now.remaining })) : null));
}

function date(api, iso) {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '' : at.toLocaleDateString(api.i18n.getLocale?.(), { day: 'numeric', month: 'long', year: 'numeric' });
}

export function ItemView({ api, item, folder, actions, sharing = null }) {
  const t = api.i18n.t;
  if (item.unreadable) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'warning' }, t('item.unreadable')));
  const rows = [];
  if (item.type === TYPES.login) {
    const { username, password, totp, uris = [] } = item.login;
    rows.push(h(Card, { key: 'login' },
      username ? h(Value, { key: 'u', api, label: t('field.username'), value: username, testid: 'item-username' }) : null,
      password ? h(Value, { key: 'p', api, label: t('field.password'), value: password, secret: true, testid: 'item-password' }) : null,
      totp ? h(Code, { key: 't', api, secret: totp }) : null));
    const addresses = uris.filter((u) => u.uri);
    if (addresses.length) {
      rows.push(h(Card, { key: 'uris', title: t('item.websites') },
        addresses.map((u, i) => h(Value, { key: `${i}:${u.uri}`, api, label: t('field.address'), value: u.uri, open: webAddress(u.uri) }))));
    }
  }
  const section = item.card ? 'card' : item.identity ? 'identity' : null;
  if (section) {
    const filled = SECTION_FIELDS[section].filter((f) => item[section][f]);
    if (filled.length) {
      rows.push(h(Card, { key: section }, filled.map((f) => h(Value, {
        key: f, api, label: t(`field.${f}`), value: item[section][f], secret: SECRET.has(f),
      }))));
    }
  }
  if (item.fields.length) {
    rows.push(h(Card, { key: 'fields', title: t('item.fields') },
      item.fields.filter((f) => f.type !== 3).map((f, i) => h(Value, {
        key: `${i}:${f.name}`, api, label: f.name || t('field.unnamed'), secret: f.type === 1,
        value: f.type === 2 ? t(f.value === 'true' ? 'common.yes' : 'common.no') : f.value,
      }))));
  }
  if (item.notes) {
    rows.push(h(Card, { key: 'notes', title: t('field.notes') },
      h(Value, { api, label: t('field.notes'), value: item.notes, testid: 'item-notes' })));
  }
  rows.push(h(History, { key: 'history', api, item, Value, date }));
  rows.push(h(Files, { key: 'files', api, item, actions, editable: item.editable && !item.deletedDate }));
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 16, padding: 16, maxWidth: 720 } },
    rows,
    sharing,
    h(Text, { tone: 'muted', size: 'xs' }, [folder?.name, item.revisionDate ? t('item.changed', { date: date(api, item.revisionDate) }) : ''].filter(Boolean).join(' · ')));
}
