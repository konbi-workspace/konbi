// Focus: the Pomodoro method on one task. A ring that empties, today's count.
import { createElement as h, useState } from 'react';
import { Button, Icon, Input, Loading } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { asEvent, clock, KEY, MINUTES, pause, read, remaining, reset, ROUNDS, skip, start, withTask } from '../lib/timer.js';
import { card, row, small, useKept } from './parts.js';

const TONE = { focus: 'var(--color-destructive)', short: 'var(--color-success, #16a34a)', long: 'var(--color-info, #3b82f6)' };

const day = (due, locale) => {
  const date = new Date(due.length === 10 ? `${due}T00:00:00` : due);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(locale || undefined, { weekday: 'long', day: 'numeric', month: 'long' });
};

/** The task worked on, or the way to choose one; without one, a few words. */
function Task({ state, change }) {
  const api = getApi();
  const t = api.i18n.t;
  const [tasks, setTasks] = useState(null);                   // null: the list is closed
  const open = async () => {
    setTasks('loading');
    try { setTasks(await api.tasks.list()); } catch { setTasks('failed'); }
  };
  const choose = (task) => { setTasks(null); void change((s) => withTask(s, task)); };
  if (tasks !== null) {
    return h('div', { style: { ...card, padding: 8, display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 320, overflowY: 'auto' } },
      tasks === 'loading' ? h(Loading) : tasks === 'failed' ? h('div', { style: { ...small, padding: 8 } }, t('task.failed'))
        : tasks.length === 0 ? h('div', { style: { ...small, padding: 8 } }, t('task.none'))
          : tasks.map((task) => h(Button, { key: task.id, variant: 'ghost', style: { justifyContent: 'flex-start', height: 'auto', minHeight: 36, textAlign: 'start', whiteSpace: 'normal' }, onClick: () => choose(task) }, task.title || t('task.untitled'))),
      h(Button, { variant: 'secondary', onClick: () => (state.task ? choose(null) : setTasks(null)) }, t(state.task ? 'task.without' : 'button.close')));
  }
  if (state.task) {
    const due = state.task.due ? day(state.task.due, api.i18n.locale) : '';
    return h('div', { style: { ...card, ...row(12, { flexWrap: 'nowrap' }) } },
      h(Icon, { name: 'square-check' }),
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('div', { style: { fontWeight: 600, overflowWrap: 'anywhere' } }, state.task.title || t('task.untitled')),
        h('div', { style: small }, due ? t('task.due', { date: due }) : t('task.one'))),
      h(Button, { variant: 'ghost', onClick: () => void open() }, t('task.change')));
  }
  return h('div', { style: { ...card, display: 'flex', flexDirection: 'column', gap: 10 } },
    h(Input, { value: state.label, 'aria-label': t('label.ask'), placeholder: t('label.ask'), onChange: (e) => { const label = e.target.value.slice(0, 200); void change((s) => ({ ...s, label })); } }),
    h('div', null, h(Button, { variant: 'secondary', icon: 'square-check', onClick: () => void open() }, t('task.choose'))));
}

export function Focus() {
  const api = getApi();
  const t = api.i18n.t;
  const { value: state, now, change } = useKept(api, KEY, read);
  const [added, setAdded] = useState(null);                  // the focus already put in the calendar
  if (!state) return null;
  const left = remaining(state, now);
  const share = left / (MINUTES[state.phase] * 60_000);
  const r = 52; const around = 2 * Math.PI * r;
  const inRound = state.done % ROUNDS;
  const note = async () => {
    try { await api.calendar.createEvent(asEvent(state.last, t('phase.focus'))); setAdded(state.last.start); api.toast.success(t('calendar.added')); } catch { api.toast.error(t('calendar.failed')); }
  };
  return h('div', { 'data-testid': 'focus', style: { display: 'flex', flexDirection: 'column', gap: 12 } },
    h(Task, { state, change }),
    h('div', { style: { fontWeight: 600, textAlign: 'center', color: TONE[state.phase] } }, t(`phase.${state.phase}`)),
    h('svg', { viewBox: '0 0 120 120', width: 240, height: 240, role: 'timer', 'aria-label': `${t(`phase.${state.phase}`)} ${clock(left)}`, style: { alignSelf: 'center', maxWidth: '70%', height: 'auto' } },
      h('circle', { cx: 60, cy: 60, r, fill: 'none', stroke: 'var(--color-border)', strokeWidth: 7 }),
      h('circle', { cx: 60, cy: 60, r, fill: 'none', stroke: TONE[state.phase], strokeWidth: 7, strokeLinecap: 'round', strokeDasharray: around, strokeDashoffset: around * (1 - share), transform: 'rotate(-90 60 60)' }),
      h('text', { x: 60, y: 61, textAnchor: 'middle', dominantBaseline: 'middle', fontSize: 26, fontWeight: 700, fill: 'currentColor', style: { fontVariantNumeric: 'tabular-nums' } }, clock(left))),
    h('div', { style: row(6, { justifyContent: 'center' }) },
      state.running
        ? h(Button, { icon: 'player-pause', onClick: () => void change(pause) }, t('button.pause'))
        : h(Button, { icon: 'player-play', onClick: () => void change(start) }, t('button.start')),
      h(Button, { variant: 'ghost', onClick: () => void change(reset) }, t('button.reset')),
      h(Button, { variant: 'ghost', onClick: () => void change(skip) }, t('button.skip'))),
    h('div', { 'aria-label': t('count.today', { count: state.done }), style: row(6, { justifyContent: 'center' }) },
      Array.from({ length: ROUNDS }, (_, i) => h('span', { key: i, style: { width: 10, height: 10, borderRadius: 5, background: i < inRound || (state.phase === 'long' && state.done > 0) ? TONE.focus : 'var(--color-border)' } })),
      h('span', { style: small }, t('count.today', { count: state.done }))),
    state.last && added !== state.last.start ? h('div', { style: { alignSelf: 'center' } }, h(Button, { size: 'sm', variant: 'secondary', icon: 'calendar-plus', onClick: () => void note() }, t('calendar.add'))) : null);
}
