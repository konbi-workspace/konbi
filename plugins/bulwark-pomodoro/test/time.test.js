import { describe, expect, it } from 'vitest';
import { ends } from '../src/lib/bar.js';
import { clock } from '../src/lib/clock.js';
import * as timers from '../src/lib/timers.js';
import * as watch from '../src/lib/stopwatch.js';

const MIN = 60_000;
const t0 = Date.parse('2026-12-17T09:00:00Z');

describe('countdowns', () => {
  it('runs several, pauses, ends each once and starts again', () => {
    let list = timers.add(timers.add([], 'Thé', 15, t0), '', 5, t0);
    const [five, tea] = list;
    list = timers.pause(list, tea.id, t0 + MIN);
    const first = timers.tick(list, t0 + 6 * MIN);
    expect(first.ended.map((t) => t.id)).toEqual([five.id]);
    expect(timers.tick(first.timers, t0 + 7 * MIN).ended).toEqual([]);
    expect(timers.remaining(first.timers[1], t0 + 60 * MIN)).toBe(14 * MIN);
    list = timers.resume(first.timers, five.id, t0 + 8 * MIN);
    expect(list[0].running).toBe(false);                      // an ended one is started again, not resumed
    expect(timers.again(list, five.id, t0 + 8 * MIN)[0]).toMatchObject({ running: true, endsAt: t0 + 13 * MIN, endedAt: null });
    expect(timers.remove(list, five.id)).toHaveLength(1);
  });
  it('takes whole minutes up to a day, and no more than twenty at once', () => {
    expect(['7', ' 90 ', '0', '1.5', 'x', '1441', null].map(timers.minutesOf)).toEqual([7, 90, null, null, null, null, null]);
    let list = [];
    for (let i = 0; i < 25; i++) list = timers.add(list, '', 5, t0 + i);
    expect(list).toHaveLength(timers.MAX_TIMERS);
  });
  it('writes hours from an hour on', () => {
    expect([clock(222_000), clock(3_900_000), clock(999, false), clock(1)]).toEqual(['03:42', '1:05:00', '00:00', '00:01']);
  });
});

describe('the stopwatch', () => {
  it('counts without the pauses, keeps laps, and goes in the calendar from start to stop', () => {
    let s = watch.start(watch.fresh('Atelier'), t0);
    s = watch.lap(s, t0 + 11 * MIN);
    s = watch.pause(s, t0 + 20 * MIN);
    expect(watch.elapsed(s, t0 + 40 * MIN)).toBe(20 * MIN);
    s = watch.start(s, t0 + 30 * MIN);
    s = watch.lap(s, t0 + 40 * MIN);
    expect(watch.laps(s)).toEqual([{ n: 2, took: 19 * MIN, total: 30 * MIN }, { n: 1, took: 11 * MIN, total: 11 * MIN }]);
    s = watch.stop(s, t0 + 47 * MIN);
    expect(watch.asEvent(s, 'Chrono')).toEqual({ title: 'Atelier', start: '2026-12-17T09:00:00Z', end: '2026-12-17T09:47:00Z' });
    expect(watch.elapsed(watch.start(s, t0 + 60 * MIN), t0 + 61 * MIN)).toBe(38 * MIN);
  });
  it('stopped while paused, ends when the work did; nothing to stop before it starts', () => {
    const paused = watch.pause(watch.start(watch.fresh(), t0), t0 + 5 * MIN);
    expect(watch.stop(paused, t0 + 50 * MIN).stoppedAt).toBe(t0 + 5 * MIN);
    expect(watch.stop(watch.fresh(), t0)).toEqual(watch.fresh());
  });
});

describe('the bar', () => {
  it('counts down the running timers and the focus, the next first', () => {
    const list = timers.add(timers.add([], 'a', 25, t0), 'b', 5, t0);
    expect(ends(timers.pause(list, list[1].id, t0), { running: true, endsAt: t0 + 10 * MIN })).toEqual([{ at: t0 + 5 * MIN, path: '' }, { at: t0 + 10 * MIN, path: 'focus' }]);
    expect(ends([], null)).toEqual([]);
  });
});
