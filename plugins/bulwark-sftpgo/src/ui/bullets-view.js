// Bullets (Drive, SPEC F45): the Bullets folder of one's Drive opens as a notebook,
// SilverBullet, whose pages are that folder's Markdown files. The webmail lays
// SilverBullet's page over this view's area (ui.showFrame, outside the sandbox: it keeps
// its own session and offline copy); this view keeps the bar, and "Files" shows the
// folder as files.

import { ShellBar } from '../lib/shell-header.js';

const SILVERBULLET_SOURCE = 'https://github.com/silverbulletmd/silverbullet/tree/3.0.1';
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';

export const BULLETS_FOLDER = '/Bullets';
export const BULLETS_COLOR = '#d97706';

/** SilverBullet's address for this server, or '' when Drive has none. */
export function bulletsAddress(config) {
  const raw = String(config?.bulletsUrl || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' ? `${u.origin}/` : '';
  } catch { return ''; }
}

/** The area's rect in this frame, for ui.showFrame. */
function rectOf(el) {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

export function BulletsView({ api, config, lead = null, covered = false, onFiles }) {
  const t = api.i18n.t;
  const area = useRef(null);
  const url = bulletsAddress(config);
  const canShow = typeof api.ui?.showFrame === 'function';
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = area.current;
    if (!el || !url || !canShow) return undefined;
    if (covered) { void api.ui.hideFrame?.(); return undefined; }
    let last = '';
    let live = true;
    const place = () => {
      if (!live) return;
      const rect = rectOf(el);
      const key = JSON.stringify(rect);
      if (key === last) return;
      last = key;
      Promise.resolve(api.ui.showFrame({ url, rect, title: t('bullets.title') })).catch(() => { if (live) setFailed(true); });
    };
    place();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
    observer?.observe(el);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      live = false;
      observer?.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      void api.ui.hideFrame?.();
    };
  }, [url, canShow, covered]);

  const filesButton = h(ToolbarButton, { icon: 'folder', label: t('bullets.files'), onClick: onFiles });
  const bar = h(ShellBar, {
    on: !!lead, title: t('bullets.title'), note: t('bullets.beta'), lead: 'menu', onMenu: lead?.props.onClick, bar: Toolbar, barProps: null,
    actions: filesButton,
  }, lead, h(Text, { weight: 'semibold' }, t('bullets.title')), h(Badge, { tone: 'warning' }, t('bullets.beta')), h(ToolbarSpacer, null), filesButton);

  // Beta, and what it stands on: SilverBullet's name, licence and source (MIT), under the notebook.
  const credit = h('div', { 'data-testid': 'bullets-credit', style: { padding: '4px 12px', fontSize: 12, color: 'var(--color-muted-foreground)', borderTop: '1px solid var(--color-border)', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
    h('span', null, t('bullets.credit')),
    h('a', { href: SILVERBULLET_SOURCE, target: '_blank', rel: 'noopener noreferrer', style: { color: 'inherit' }, onClick: (e) => { if (api.ui.openExternalUrl) { e.preventDefault(); void api.ui.openExternalUrl(SILVERBULLET_SOURCE); } } }, t('bullets.source')));

  const notice = !url ? h(Alert, { tone: 'warning' }, t('bullets.noServer'))
    : !canShow || failed ? h(Alert, { tone: 'warning' }, t('bullets.olderWebmail'), ' ',
      h(Button, { size: 'sm', variant: 'secondary', onClick: () => void api.ui.openExternalUrl?.(url) }, t('bullets.openTab')))
    : null;

  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }, 'data-testid': 'bullets-view' },
    bar,
    notice ? h('div', { style: { padding: 16 } }, notice)
      : h('div', { ref: area, style: { flex: 1, minHeight: 0, position: 'relative' }, 'data-testid': 'bullets-area' }),
    credit);
}
