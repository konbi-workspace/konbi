// Chrono: start, laps, pause; once stopped, into the calendar.
import { createElement as h, useState } from 'react';
import { Button, Input } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { clock, hour } from '../lib/clock.js';
import { asEvent, clear, elapsed, KEY, lap, laps, pause, read, start, stop } from '../lib/stopwatch.js';
import { border, digits, row, small, useKept } from './parts.js';

export function Stopwatch() {
  const api = getApi();
  const t = api.i18n.t;
  const { value: s, now, change } = useKept(api, KEY, read);
  const [adding, setAdding] = useState(false);
  if (!s) return null;
  const at = (ms) => hour(ms, api.i18n.locale);
  const button = (text, how, more) => h(Button, { variant: 'secondary', onClick: () => void change(how), ...more }, t(text));
  const note = async () => {
    setAdding(true);
    try {
      await api.calendar.createEvent(asEvent(s, t('tab.stopwatch')));
      await change((now_) => ({ ...now_, added: true }));
      api.toast.success(t('calendar.added'));
    } catch { api.toast.error(t('calendar.failed')); }
    setAdding(false);
  };
  const buttons = s.startedAt === null
    ? [button('button.start', start, { key: 'start', variant: 'primary', icon: 'player-play' })]
    : s.stoppedAt
      ? [
        s.added ? null : h(Button, { key: 'add', icon: 'calendar-plus', busy: adding, onClick: () => void note() }, t('calendar.add')),
        button('button.resume', start, { key: 'resume' }),
        button('button.clear', (kept) => ({ ...clear(), name: kept.name }), { key: 'clear', variant: 'ghost' }),
      ]
      : [
        s.running ? button('button.lap', lap, { key: 'lap', icon: 'flag' }) : null,
        s.running
          ? button('button.pause', pause, { key: 'pause', variant: 'primary', icon: 'player-pause' })
          : button('button.resume', start, { key: 'resume', variant: 'primary', icon: 'player-play' }),
        button('button.stop', stop, { key: 'stop', icon: 'player-stop' }),
      ];
  const state = s.stoppedAt ? t('watch.stopped', { from: at(s.startedAt), to: at(s.stoppedAt) })
    : s.startedAt === null ? '' : s.running ? t('watch.since', { time: at(s.startedAt) }) : t('timer.paused');
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 16 } },
    h(Input, { value: s.name, 'aria-label': t('watch.name'), placeholder: t('watch.name'), maxLength: 200, onChange: (e) => { const name = e.target.value; void change((kept) => ({ ...kept, name })); } }),
    h('div', { style: { textAlign: 'center' } },
      h('div', { role: 'timer', style: { ...digits, fontSize: 'clamp(48px, 14vw, 64px)', lineHeight: 1.2 } }, clock(elapsed(s, now), false)),
      h('div', { style: { ...small, minHeight: 18 } }, state)),
    h('div', { style: row(10, { justifyContent: 'center' }) }, buttons),
    h('div', null, laps(s).map((one) => h('div', { key: one.n, 'data-testid': 'lap', style: row(12, { padding: '10px 2px', borderBottom: border, fontVariantNumeric: 'tabular-nums' }) },
      h('span', { style: { flex: 1 } }, t('watch.lap', { n: one.n })),
      h('span', { style: small }, `+ ${clock(one.took, false)}`),
      h('b', null, clock(one.total, false))))));
}
