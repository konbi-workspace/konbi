// What the keys do, listed: over the page on "?", and in Settings.
import { createElement as h } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import { KEYS } from '../lib/keys.js';
import { line } from './common.js';

export function KeyList({ api }) {
  const t = api.i18n.t;
  return h('dl', { style: { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 16px', margin: 0, fontSize: 14 } },
    KEYS.map(([keys, what]) => [
      h('dt', { key: `${what}-k` }, h('kbd', { style: { border: line, borderRadius: 6, padding: '1px 8px', fontSize: 12, background: 'var(--color-muted)', whiteSpace: 'nowrap' } }, keys)),
      h('dd', { key: `${what}-d`, style: { margin: 0 } }, t(`key.${what}`)),
    ]));
}

export function Help({ api, onClose }) {
  const t = api.i18n.t;
  return h('div', {
    onClick: onClose, 'data-testid': 'help',
    style: { position: 'fixed', inset: 0, zIndex: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: 'rgba(0,0,0,.35)' },
  },
  h('div', {
    role: 'dialog', 'aria-label': t('key.title'), onClick: (e) => e.stopPropagation(),
    style: { background: 'var(--color-background)', color: 'var(--color-foreground)', border: line, borderRadius: 12, padding: 20, maxWidth: 380, width: '100%', maxHeight: '100%', overflowY: 'auto' },
  },
  h('div', { style: { display: 'flex', alignItems: 'center', marginBottom: 12 } },
    h('strong', { style: { flex: 1 } }, t('key.title')),
    h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: onClose })),
  h(KeyList, { api })));
}
