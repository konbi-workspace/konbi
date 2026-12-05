// The bar under a list in Drive and Photos: the space used and allowed, and what is listed
// (or selected). Each plugin finds the figures; this draws them.

import { createElement as h } from 'react';
import { Icon } from '@plugin-host/ui';
import { formatSize } from './size.js';
import { statusText } from './status-texts.js';
import { fill } from './usage.js';

export const STATUS_HEIGHT = 32;
const COLOR = { ok: 'var(--color-primary)', almost: 'var(--color-warning)', full: 'var(--color-destructive)' };

/** `t(key)`, or `key_one` for one. */
export const counted = (t, key, count, more) => t(count === 1 ? `${key}_one` : key, { count, ...more });

/**
 * `usage`: {used, quota} in bytes (quota 0: no limit), null while unknown.
 * `details`: more about the space, shown where there is room. `notes`: shown always.
 * `count`: the items listed, or selected with `picked`; null: none to tell of.
 * `size`: their bytes, where known; `sizeNote` explains it.
 * `short`: little room.
 */
export function StatusBar({ api, usage, details = [], notes = [], count = null, picked = false, size = 0, sizeNote, short = false }) {
  const t = statusText(api);
  const locale = api.i18n.getLocale?.();
  const bytes = (n) => formatSize(n, locale);
  const space = usage ? fill(usage) : null;
  const summary = count === null ? '' : counted(t, picked ? 'status.selected' : 'status.items', count) + (size ? ` · ${bytes(size)}` : '');
  const used = !usage ? '' : !space ? t('status.usedOnly', { used: bytes(usage.used) })
    : t(short ? 'status.usedShort' : 'status.used', { used: bytes(usage.used), quota: bytes(usage.quota) });
  const level = space && space.level !== 'ok' ? t(`status.${space.level}`) : '';
  const all = [space ? t('status.free', { free: bytes(space.free) }) : null, ...(usage ? details : [])].filter(Boolean);
  const beside = [level, ...notes, ...(short ? [] : all)].filter(Boolean);
  const tip = [used, level, ...all, ...notes].filter(Boolean).join('\n');

  return h('div', { 'data-testid': 'status-bar', style: { flex: 'none', height: STATUS_HEIGHT, display: 'flex', alignItems: 'center', gap: 12, padding: '0 12px', borderTop: '1px solid var(--color-border)', background: 'var(--color-background)', color: 'var(--color-muted-foreground)', fontSize: 12, whiteSpace: 'nowrap' } },
    h('div', { 'data-testid': 'status-space', title: tip || undefined, style: { flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, overflow: 'hidden' } },
      usage ? h(Icon, { name: 'database', size: 'sm' }) : null,
      space ? h('div', { role: 'progressbar', 'aria-label': t('status.label'), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(space.percent), 'aria-valuetext': used,
        style: { flex: 'none', width: short ? 48 : 96, height: 6, borderRadius: 3, background: 'var(--color-muted)', overflow: 'hidden' } },
        h('div', { style: { width: `${space.percent}%`, minWidth: usage.used > 0 ? 3 : 0, height: '100%', background: COLOR[space.level] } })) : null,
      h('span', { style: { flex: 'none', color: space?.level === 'full' ? COLOR.full : undefined } }, used),
      beside.length ? h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, `· ${beside.join(' · ')}`) : null),
    summary ? h('span', { 'data-testid': 'status-count', title: size ? sizeNote : undefined, style: { flex: 'none' } }, summary) : null);
}
