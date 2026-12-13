// The app's frame, laid out like Bulwark's other apps: a left menu (views, types, folders,
// Trash, Lock at the foot) and the content on the right. On phones the menu covers the page
// while open.
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useState } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import { NavRow, Rule, SectionLabel, inputStyle, tint } from './parts.js';

const WIDTH = 256;
const TYPE_ROWS = [['login', 'key', '--color-chart-1'], ['card', 'credit-card', '--color-chart-2'], ['identity', 'user', '--color-chart-4'], ['note', 'file-text', '--color-chart-5']];

/** The shared vaults and their collections, with the way to their management. */
function Shared({ api, data, view, counts, row, onView }) {
  const t = api.i18n.t;
  const vaults = data.organisations ?? [];
  const waiting = data.waiting ?? [];
  const setup = !!data.creator && !vaults.length && !waiting.length;
  if (!vaults.length && !waiting.length && !setup) return null;
  return [
    h(SectionLabel, { key: 'label' }, t('nav.shared')),
    vaults.map((o) => [
      h('div', { key: o.id, style: { display: 'flex', alignItems: 'center' } },
        h('div', { style: { flex: 1, minWidth: 0 } }, row(`org:${o.id}`, 'users', '--color-chart-2', o.name, counts[`org:${o.id}`])),
        o.manages ? h('div', { style: { paddingInlineEnd: 8, display: 'flex' }, 'data-testid': 'nav-manage' },
          h(ToolbarButton, { icon: 'settings', label: t('nav.manage', { name: o.name }), compact: true, active: view === `manage:${o.id}`, onClick: () => onView(`manage:${o.id}`) })) : null),
      (data.collections ?? []).filter((c) => c.organizationId === o.id).map((c) => h('div', { key: c.id, style: { paddingInlineStart: 14 } },
        row(`col:${c.id}`, 'folder', '--color-chart-2', c.name || t('folder.unreadable'), counts[`col:${c.id}`]))),
    ]),
    waiting.map((o) => row(`waiting:${o.id}`, 'clock', '--color-warning', t('nav.waiting', { name: o.name }))),
    setup ? row('setup', 'users', '--color-muted-foreground', t('nav.setup')) : null,
  ];
}

export function Sidebar({ api, narrow, view, data, counts, folders, folderCounts, onView, onClose, onNewFolder, onLock }) {
  const t = api.i18n.t;
  const [naming, setNaming] = useState(null);
  const row = (id, icon, color, label, count) => h(NavRow, {
    key: id, icon, color: tint(color), label, count, active: view === id, testid: `nav-${id}`, onClick: () => onView(id),
  });
  const submit = async (e) => {
    e.preventDefault();
    const name = naming?.trim();
    setNaming(null);
    if (name) await onNewFolder(name);
  };
  return h('nav', {
    'aria-label': t('nav.menu'),
    style: {
      display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0, background: 'var(--color-secondary, var(--color-background))',
      borderInlineEnd: '1px solid var(--color-border)',
      ...(narrow ? { position: 'fixed', inset: 0, zIndex: 20, width: '100%' } : { width: WIDTH, flex: `0 0 ${WIDTH}px` }),
    },
  },
  h(ShellBar, { on: narrow, title: t('page.title'), lead: 'back', onBack: onClose, bar: 'div', barProps: { style: { display: 'flex', alignItems: 'center', gap: 8, height: 56, flex: 'none', padding: '0 8px 0 14px', borderBottom: '1px solid var(--color-border)', fontWeight: 600, fontSize: 15, color: 'var(--color-foreground)' } } },
    narrow ? h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: onClose }) : null,
    h('span', { style: { flex: 1 } }, t('page.title'))),
  h('div', { style: { flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: '6px 0' } },
    row('all', 'lock', '--color-chart-1', t('view.all'), counts.all),
    row('favourites', 'star', '--color-warning', t('view.favourites'), counts.favourites),
    h(SectionLabel, null, t('nav.types')),
    TYPE_ROWS.map(([id, icon, color]) => row(id, icon, color, t(`view.${id}`), counts[id])),
    h(SectionLabel, {
      action: h(ToolbarButton, { icon: 'plus', label: t('folder.new'), compact: true, onClick: () => setNaming('') }),
    }, t('nav.folders')),
    folders.map((f) => row(`folder:${f.id}`, 'folder', '--color-warning', f.name || t('folder.unreadable'), folderCounts[f.id])),
    naming === null ? null : h('form', { onSubmit: submit, style: { padding: '4px 14px' } },
      h('input', {
        autoFocus: true, value: naming, placeholder: t('folder.name'), 'aria-label': t('folder.name'), 'data-testid': 'new-folder', style: inputStyle,
        onChange: (e) => setNaming(e.target.value), onBlur: submit, onKeyDown: (e) => { if (e.key === 'Escape') setNaming(null); },
      })),
    h(Shared, { api, data, view, counts, row, onView }),
    h(Rule),
    row('trash', 'trash', '--color-muted-foreground', t('view.trash'), counts.trash)),
  h('div', { style: { flex: 'none', borderTop: '1px solid var(--color-border)', padding: '6px 0' } },
    row('tools', 'wand', '--color-muted-foreground', t('nav.tools')),
    row('account', 'user', '--color-muted-foreground', t('nav.account')),
    h(NavRow, { icon: 'lock', label: t('nav.lock'), testid: 'nav-lock', onClick: onLock })));
}
