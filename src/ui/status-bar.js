// The bar under Drive's list (SPEC F32): the space used and allowed, and what the folder (or
// the selection) holds. The space comes from konbi's service; without it, the bar has the
// folder's figures only.

import { createElement as h, useEffect, useState } from 'react';
import { Icon } from '@plugin-host/ui';
import { formatSize } from '../lib/format.js';
import { projectsClient } from '../lib/projects.js';
import { fill, weigh } from '../lib/usage.js';

export const STATUS_HEIGHT = 32;
const COLOR = { ok: 'var(--color-primary)', almost: 'var(--color-warning)', full: 'var(--color-destructive)' };

/** The person's space, asked again whenever `after` changes; null while unknown. */
export function useUsage(api, after) {
  const [usage, setUsage] = useState(null);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const service = await projectsClient(api);
        const found = service ? await service.usage() : null;
        if (live) setUsage(Number.isFinite(found?.used) ? found : null);
      } catch { /* keep what was shown */ }
    })();
    return () => { live = false; };
  }, [api, after]);
  return usage;
}

const counted = (t, key, count, more) => t(count === 1 ? `${key}_one` : key, { count, ...more });

/** `entries`: the folder's, null when they aren't what is listed (a search, loading).
 * `picked`: the ticked ones. `network`: inside a network folder. `short`: little room. */
export function StatusBar({ api, usage, entries = null, picked = [], network = false, short = false }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const size = (n) => formatSize(n, locale);
  const space = usage ? fill(usage) : null;
  const listed = picked.length ? picked : entries;
  const here = listed ? weigh(listed) : null;
  const summary = here ? counted(t, picked.length ? 'status.selected' : 'status.items', here.count) + (here.size ? ` · ${size(here.size)}` : '') : '';

  const used = !usage ? '' : !space ? t('status.usedOnly', { used: size(usage.used) })
    : t(short ? 'status.usedShort' : 'status.used', { used: size(usage.used), quota: size(usage.quota) });
  const level = space && space.level !== 'ok' ? t(`status.${space.level}`) : '';
  // Everything, for the tooltip; beside the used figure, what there is room for.
  const details = !usage ? [] : [
    space ? t('status.free', { free: size(space.free) }) : null,
    usage.photos ? t('status.photos', { size: size(usage.photos) }) : null,
    usage.files != null ? counted(t, 'status.files', usage.files) : null,
  ].filter(Boolean);
  const beside = [level || null, network ? t('status.network') : null, ...(short ? [] : details)].filter(Boolean);
  const tip = [used, level, ...details, network ? t('status.network') : null].filter(Boolean).join('\n');

  return h('div', { 'data-testid': 'drive-status', style: { flex: 'none', height: STATUS_HEIGHT, display: 'flex', alignItems: 'center', gap: 12, padding: '0 12px', borderTop: '1px solid var(--color-border)', background: 'var(--color-background)', color: 'var(--color-muted-foreground)', fontSize: 12, whiteSpace: 'nowrap' } },
    h('div', { 'data-testid': 'drive-space', title: tip || undefined, style: { flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 8, overflow: 'hidden' } },
      usage ? h(Icon, { name: 'database', size: 'sm' }) : null,
      space ? h('div', { role: 'progressbar', 'aria-label': t('status.label'), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(space.percent), 'aria-valuetext': used,
        style: { flex: 'none', width: short ? 48 : 96, height: 6, borderRadius: 3, background: 'var(--color-muted)', overflow: 'hidden' } },
        h('div', { style: { width: `${space.percent}%`, minWidth: usage.used > 0 ? 3 : 0, height: '100%', background: COLOR[space.level] } })) : null,
      h('span', { style: { flex: 'none', color: space?.level === 'full' ? COLOR.full : undefined } }, used),
      beside.length ? h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, `· ${beside.join(' · ')}`) : null),
    summary ? h('span', { 'data-testid': 'drive-count', title: here.size ? t('status.sizeNote') : undefined, style: { flex: 'none' } }, summary) : null);
}
