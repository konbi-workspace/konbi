import { describe, expect, it } from 'vitest';
import { bar } from '../src/lib/bar.js';
import { clock } from '../src/lib/clock.js';
import * as tracks from '../src/lib/tracks.js';
import * as watch from '../src/lib/stopwatch.js';

const MIN = 60_000;
const t0 = Date.parse('2026-12-17T09:00:00Z');

describe('time on tasks', () => {
  it('adds up what is stopped and started again, one stopwatch per task', () => {
    let list = tracks.open([], { task: { id: 7, title: 'Devis' } }, t0);
    const { id } = list[0];
    list = tracks.stop(list, id, t0 + 10 * MIN);
    expect(tracks.stop(list, id, t0 + 30 * MIN)).toEqual(list);
    expect(tracks.spent(list[0], t0 + 60 * MIN)).toBe(10 * MIN);
    list = tracks.open(tracks.open(list, { name: 'Atelier' }, t0 + 20 * MIN), { task: { id: 7, title: 'Devis' } }, t0 + 60 * MIN);
    expect(list.map((t) => t.title)).toEqual(['Devis', 'Atelier']);
    expect(tracks.spent(list[0], t0 + 65 * MIN)).toBe(15 * MIN);
    list = tracks.stop(list, id, t0 + 65 * MIN);
    expect(list[0].sessions).toEqual([{ from: t0, to: t0 + 10 * MIN }, { from: t0 + 60 * MIN, to: t0 + 65 * MIN }]);
    expect(tracks.remove(list, id)).toHaveLength(1);
  });
  it('keeps each unnamed one apart, and no more than thirty', () => {
    let list = [];
    for (let i = 0; i < 35; i++) list = tracks.open(list, {}, t0 + i);
    expect(list).toHaveLength(tracks.MAX_TRACKS);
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
  it('counts down the focus and counts up the running tasks, the last started first', () => {
    let list = tracks.open(tracks.open([], { name: 'a' }, t0), { name: 'b' }, t0 + MIN);
    expect(bar(list, { running: true, endsAt: t0 + 10 * MIN })).toEqual({ ends: [{ at: t0 + 10 * MIN, path: 'focus' }], since: [{ from: t0 + MIN, path: '' }, { from: t0, path: '' }] });
    list = tracks.stop(list, list[0].id, t0 + 2 * MIN);
    expect(bar(list, null)).toEqual({ ends: [], since: [{ from: t0, path: '' }] });
  });
});
