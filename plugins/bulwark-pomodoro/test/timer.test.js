import { describe, expect, it } from 'vitest';
import { asEvent, clock, initial, pause, read, remaining, skip, start, tick, withTask } from '../src/lib/timer.js';

const MIN = 60_000;
const t0 = Date.parse('2026-12-13T09:00:00Z');

describe('the method', () => {
  it('runs 25 minutes, holds when paused, and ends in a short break that waits', () => {
    let s = start(initial(t0), t0);
    expect(clock(remaining(s, t0 + 10 * MIN))).toBe('15:00');
    s = pause(s, t0 + 10 * MIN);
    expect(remaining(s, t0 + 90 * MIN)).toBe(15 * MIN);
    s = start(s, t0 + 90 * MIN);
    const { state, ended } = tick(s, t0 + 105 * MIN);
    expect(ended).toBe('focus');
    expect(state).toMatchObject({ phase: 'short', running: false, done: 1 });
  });
  it('gives the long break after the fourth focus; a skipped one does not count', () => {
    let s = initial(t0);
    for (let i = 0; i < 4; i++) { s = tick(start(s, t0), t0 + 25 * MIN).state; if (i < 3) s = skip(s); }
    expect(s).toMatchObject({ phase: 'long', done: 4 });
    expect(skip(initial(t0))).toMatchObject({ phase: 'short', done: 0 });
  });
  it('counts again on a new day', () => {
    expect(read({ ...initial(t0), done: 3 }, t0 + 48 * 60 * MIN).done).toBe(0);
  });
  it('writes a finished focus as an event', () => {
    expect(asEvent({ label: '', start: t0, end: t0 + 25 * MIN }, 'Focus')).toEqual({ title: 'Focus', start: '2026-12-13T09:00:00Z', end: '2026-12-13T09:25:00Z' });
  });
  it('takes a task, or none', () => {
    const s = withTask(initial(t0), { id: 't1', title: 'Devis', dueDate: '2026-12-18' });
    expect(s).toMatchObject({ label: 'Devis', task: { id: 't1', due: '2026-12-18' } });
    expect(withTask(s, null)).toMatchObject({ label: '', task: null });
  });
});
