// The app's page: its name and the three tabs. The tab is in the address (path), so the bar's
// countdown opens the right one.
import { createElement as h, useEffect, useState } from 'react';
import { getApi } from '../lib/host.js';
import { Focus } from './focus.js';
import { border, muted } from './parts.js';
import { Stopwatch } from './stopwatch.js';
import { Timers } from './timers.js';

export const PAGE_ID = 'pomodoro';
const TABS = [
  { path: '', label: 'tab.timer', view: Timers },
  { path: 'chrono', label: 'tab.stopwatch', view: Stopwatch },
  { path: 'focus', label: 'tab.focus', view: Focus },
];

export function TimePage({ path = '' }) {
  const api = getApi();
  const t = api.i18n.t;
  const [tab, setTab] = useState(path);
  useEffect(() => setTab(path), [path]);
  const shown = TABS.find((one) => one.path === tab) ?? TABS[0];
  const go = (next) => {
    setTab(next);
    void api.ui.openPage?.(PAGE_ID, next, { replace: true });
  };
  return h('div', { 'data-testid': 'time', style: { height: '100%', display: 'flex', flexDirection: 'column', color: 'var(--color-foreground)', fontSize: 14 } },
    h('header', { style: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 24px', padding: '10px 16px', borderBottom: border } },
      h('h1', { style: { margin: 0, fontSize: 16, fontWeight: 600 } }, t('page.title')),
      h('div', { role: 'tablist', 'aria-label': t('page.title'), style: { display: 'flex', gap: 4, padding: 4, borderRadius: 8, background: 'var(--color-muted)', flex: '1 1 240px', maxWidth: 360 } },
        TABS.map((one) => {
          const on = one === shown;
          return h('button', {
            key: one.path, type: 'button', role: 'tab', 'aria-selected': on, onClick: () => go(one.path),
            style: { flex: 1, border: 0, borderRadius: 6, padding: '6px 12px', cursor: 'pointer', font: 'inherit', fontWeight: 500, background: on ? 'var(--color-background)' : 'transparent', color: on ? 'var(--color-foreground)' : muted, boxShadow: on ? '0 1px 2px #0002' : 'none' },
          }, t(one.label));
        }))),
    h('div', { style: { flex: 1, overflowY: 'auto', padding: '20px 16px' } },
      h('div', { style: { maxWidth: 640, margin: '0 auto' } }, h(shown.view))));
}
