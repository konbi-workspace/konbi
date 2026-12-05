// What Drive and Photos show about their contents: the space used and allowed, at the foot of
// the left menu, and the bar under a list with what is listed (or selected). Each plugin finds
// the figures; this draws them.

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
 * The foot of the left menu. `usage`: {used, quota} in bytes (quota 0: no limit), null while
 * unknown (nothing is drawn). `details`: more about the space, a line each.
 */
export function UsageFooter({ api, usage, details = [] }) {
  if (!usage) return null;
  const t = statusText(api);
  const locale = api.i18n.getLocale?.();
  const bytes = (n) => formatSize(n, locale);
  const space = fill(usage);
  const used = space ? t('status.used', { used: bytes(usage.used), quota: bytes(usage.quota) }) : t('status.usedOnly', { used: bytes(usage.used) });
  const level = space && space.level !== 'ok' ? t(`status.${space.level}`) : '';
  const more = [space ? t('status.free', { free: bytes(space.free) }) : null, ...details].filter(Boolean);

  return h('div', { 'data-testid': 'status-space', style: { flex: 'none', display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 14px 12px', borderTop: '1px solid var(--color-border)', color: 'var(--color-muted-foreground)', fontSize: 12, lineHeight: '16px', overflowWrap: 'anywhere' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, color: space?.level === 'full' ? COLOR.full : 'var(--color-foreground)' } },
      h(Icon, { name: 'database', size: 'sm' }),
      h('span', { style: { minWidth: 0 } }, used)),
    space ? h('div', { role: 'progressbar', 'aria-label': t('status.label'), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(space.percent), 'aria-valuetext': used,
      style: { height: 6, borderRadius: 3, background: 'var(--color-muted)', overflow: 'hidden' } },
      h('div', { style: { width: `${space.percent}%`, minWidth: usage.used > 0 ? 3 : 0, height: '100%', background: COLOR[space.level] } })) : null,
    level ? h('div', { style: { color: COLOR[space.level], fontWeight: 600 } }, level) : null,
    more.map((line) => h('div', { key: line }, line)));
}

/**
 * The bar under a list. `notes`: about what is listed.
 * `count`: the items listed, or selected with `picked`; null: none to tell of.
 * `size`: their bytes, where known; `sizeNote` explains it.
 */
export function StatusBar({ api, notes = [], count = null, picked = false, size = 0, sizeNote }) {
  const t = statusText(api);
  const bytes = (n) => formatSize(n, api.i18n.getLocale?.());
  const summary = count === null ? '' : counted(t, picked ? 'status.selected' : 'status.items', count) + (size ? ` · ${bytes(size)}` : '');
  const beside = notes.filter(Boolean).join(' · ');

  return h('div', { 'data-testid': 'status-bar', style: { flex: 'none', height: STATUS_HEIGHT, display: 'flex', alignItems: 'center', gap: 12, padding: '0 12px', borderTop: '1px solid var(--color-border)', background: 'var(--color-background)', color: 'var(--color-muted-foreground)', fontSize: 12, whiteSpace: 'nowrap' } },
    h('span', { title: beside || undefined, style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } }, beside),
    summary ? h('span', { 'data-testid': 'status-count', title: size ? sizeNote : undefined, style: { flex: 'none' } }, summary) : null);
}
