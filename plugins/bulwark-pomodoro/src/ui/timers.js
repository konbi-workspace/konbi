// Minuteur: a name if one wants, a duration, and as many countdowns as needed.
import { createElement as h, useState } from 'react';
import { Button, Input } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { clock, hour } from '../lib/clock.js';
import { add, again, KEY, MAX_TIMERS, minutesOf, pause, PRESETS, read, remaining, remove, resume } from '../lib/timers.js';
import { card, digits, row, small, useKept } from './parts.js';

export function Timers() {
  const api = getApi();
  const t = api.i18n.t;
  const { value: timers, now, change } = useKept(api, KEY, read);
  const [name, setName] = useState('');
  const [free, setFree] = useState(null);                     // the free duration being typed, or null
  if (!timers) return null;
  const full = timers.length >= MAX_TIMERS;
  const start = (minutes) => { void change((list, at) => add(list, name, minutes, at)); setName(''); setFree(null); };
  const typed = minutesOf(free);
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 16 } },
    h('div', { style: { ...card, display: 'flex', flexDirection: 'column', gap: 10 } },
      h(Input, { value: name, 'aria-label': t('timer.name'), placeholder: t('timer.name'), maxLength: 80, onChange: (e) => setName(e.target.value) }),
      h('div', { style: row() },
        PRESETS.map((m) => h(Button, { key: m, variant: 'secondary', disabled: full, onClick: () => start(m) }, t('timer.minutes', { count: m }))),
        h(Button, { variant: 'ghost', 'aria-expanded': free !== null, disabled: full, onClick: () => setFree(free === null ? '' : null) }, t('timer.free'))),
      free === null ? null : h('form', { style: row(), onSubmit: (e) => { e.preventDefault(); if (typed) start(typed); } },
        h('div', { style: { width: 140 } }, h(Input, { type: 'number', min: 1, max: 1440, inputMode: 'numeric', autoFocus: true, value: free, 'aria-label': t('timer.freeLabel'), placeholder: t('timer.freeLabel'), onChange: (e) => setFree(e.target.value) })),
        h(Button, { type: 'submit', disabled: !typed }, t('button.start'))),
      full ? h('div', { style: small }, t('timer.full', { count: MAX_TIMERS })) : null),
    timers.map((timer) => {
      const left = remaining(timer, now);
      const title = timer.name || t('timer.unnamed', { count: timer.minutes });
      const state = timer.endedAt ? t('timer.ended', { time: hour(timer.endedAt, api.i18n.locale) })
        : timer.running ? t('timer.rings', { time: hour(timer.endsAt, api.i18n.locale) }) : t('timer.paused');
      return h('div', { key: timer.id, 'data-testid': 'timer', style: card },
        h('div', { style: row(12, { flexWrap: 'nowrap' }) },
          h('div', { style: { flex: 1, minWidth: 0 } },
            h('div', { style: { fontWeight: 600, overflowWrap: 'anywhere' } }, title),
            h('div', { style: small }, `${t('timer.minutes', { count: timer.minutes })} · ${state}`)),
          h('div', { role: 'timer', style: { ...digits, fontSize: 30, color: timer.endedAt ? 'var(--color-destructive)' : undefined } }, clock(left)),
          timer.endedAt
            ? h(Button, { variant: 'secondary', size: 'icon', icon: 'rotate', 'aria-label': t('button.again'), title: t('button.again'), onClick: () => void change((list, at) => again(list, timer.id, at)) })
            : timer.running
              ? h(Button, { variant: 'secondary', size: 'icon', icon: 'player-pause', 'aria-label': t('button.pause'), title: t('button.pause'), onClick: () => void change((list, at) => pause(list, timer.id, at)) })
              : h(Button, { variant: 'secondary', size: 'icon', icon: 'player-play', 'aria-label': t('button.resume'), title: t('button.resume'), onClick: () => void change((list, at) => resume(list, timer.id, at)) }),
          h(Button, { variant: 'ghost', size: 'icon', icon: 'x', 'aria-label': t('button.close'), title: t('button.close'), onClick: () => void change((list) => remove(list, timer.id)) })),
        h('div', { style: { height: 4, borderRadius: 2, marginTop: 12, background: 'var(--color-muted)' } },
          h('div', { style: { height: 4, borderRadius: 2, background: 'var(--color-primary)', width: `${100 - (left / (timer.minutes * 60_000)) * 100}%` } })));
    }));
}
