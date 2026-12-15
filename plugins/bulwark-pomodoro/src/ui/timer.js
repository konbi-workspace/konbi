// The timer: a ring that empties, Start and Pause, what one works on, today's count.
import { createElement as h, useCallback, useEffect, useState } from 'react';
import { Button, Input } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { asEvent, clock, KEY, MINUTES, pause, read, remaining, reset, ROUNDS, skip, start } from '../lib/timer.js';

const muted = 'var(--color-muted-foreground)';
const TONE = { focus: 'var(--color-destructive)', short: 'var(--color-success, #16a34a)', long: 'var(--color-info, #3b82f6)' };

/** The kept state, read again twice a second: the other frames write it too. */
function useTimer(api) {
  const [state, setState] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const load = useCallback(async () => {
    const at = Date.now();
    const kept = await api.storage.get(KEY);
    setState(read(kept, at)); setNow(at);
  }, [api]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 500);
    return () => clearInterval(timer);
  }, [load]);
  const change = async (how) => {
    const at = Date.now();
    const next = how(read(await api.storage.get(KEY), at), at);
    await api.storage.set(KEY, next);
    setState(next); setNow(at);
  };
  return { state, now, change };
}

function Timer({ size, context }) {
  const api = getApi();
  const t = api.i18n.t;
  const { state, now, change } = useTimer(api);
  const [added, setAdded] = useState(null);                  // the focus already put in the calendar
  if (!state) return null;
  const left = remaining(state, now);
  const share = left / (MINUTES[state.phase] * 60_000);
  const r = 52; const around = 2 * Math.PI * r;
  const inRound = state.done % ROUNDS;
  const event = context?.event?.title;
  const note = async () => {
    try { await api.calendar.createEvent(asEvent(state.last, t('phase.focus'))); setAdded(state.last.start); api.toast.success(t('calendar.added')); } catch { api.toast.error(t('calendar.failed')); }
  };
  return h('div', { 'data-testid': 'pomodoro', style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: 14, fontSize: 14, color: 'var(--color-foreground)' } },
    h('div', { style: { fontWeight: 600, color: TONE[state.phase] } }, t(`phase.${state.phase}`)),
    h('svg', { viewBox: '0 0 120 120', width: size, height: size, role: 'timer', 'aria-label': `${t(`phase.${state.phase}`)} ${clock(left)}` },
      h('circle', { cx: 60, cy: 60, r, fill: 'none', stroke: 'var(--color-border)', strokeWidth: 7 }),
      h('circle', { cx: 60, cy: 60, r, fill: 'none', stroke: TONE[state.phase], strokeWidth: 7, strokeLinecap: 'round', strokeDasharray: around, strokeDashoffset: around * (1 - share), transform: 'rotate(-90 60 60)' }),
      h('text', { x: 60, y: 61, textAnchor: 'middle', dominantBaseline: 'middle', fontSize: 26, fontWeight: 700, fill: 'currentColor', style: { fontVariantNumeric: 'tabular-nums' } }, clock(left))),
    h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' } },
      state.running
        ? h(Button, { variant: 'secondary', onClick: () => void change(pause) }, t('button.pause'))
        : h(Button, { onClick: () => void change(start) }, t('button.start')),
      h(Button, { variant: 'ghost', onClick: () => void change(reset) }, t('button.reset')),
      h(Button, { variant: 'ghost', onClick: () => void change(skip) }, t('button.skip'))),
    h('div', { style: { width: '100%', maxWidth: 320 } }, h(Input, { value: state.label, 'aria-label': t('label.ask'), placeholder: t('label.ask'), onChange: (e) => { const label = e.target.value.slice(0, 200); void change((s) => ({ ...s, label })); } })),
    event && event !== state.label ? h(Button, { size: 'sm', variant: 'ghost', onClick: () => void change((s) => ({ ...s, label: String(event).slice(0, 200) })) }, t('label.fromEvent', { title: String(event).slice(0, 40) })) : null,
    h('div', { 'aria-label': t('count.today', { count: state.done }), style: { display: 'flex', alignItems: 'center', gap: 6 } },
      Array.from({ length: ROUNDS }, (_, i) => h('span', { key: i, style: { width: 10, height: 10, borderRadius: 5, background: i < inRound || (state.phase === 'long' && state.done > 0) ? TONE.focus : 'var(--color-border)' } })),
      h('span', { style: { fontSize: 12.5, color: muted } }, t('count.today', { count: state.done }))),
    state.last && added !== state.last.start ? h(Button, { size: 'sm', variant: 'secondary', icon: 'calendar-plus', onClick: () => void note() }, t('calendar.add')) : null);
}

export const PomodoroPanel = ({ context } = {}) => h(Timer, { size: 130, context });
export const PomodoroPage = () => h('div', { style: { maxWidth: 420, margin: '4vh auto' } }, h(Timer, { size: 240 }));
