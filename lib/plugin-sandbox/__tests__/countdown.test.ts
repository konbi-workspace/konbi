import { afterEach, describe, expect, it } from 'vitest';
import { clearCountdown, countdown, clockText, nextEnd, setCountdown, shownAt } from '../countdown';

afterEach(() => clearCountdown());

describe('the countdown in the app bar (konbi)', () => {
  it('gives the next end still to come, whatever order they were said in', () => {
    setCountdown('pomodoro', { page: 'pomodoro', ends: [{ at: 5000, path: 'focus' }, { at: 2000, path: '' }] });
    expect(nextEnd(countdown(), 1000)).toEqual({ at: 2000, path: '' });
    expect(nextEnd(countdown(), 2000)).toEqual({ at: 5000, path: 'focus' });
    expect(nextEnd(countdown(), 5000)).toBeNull();
  });
  it('goes with null, an empty list or its plugin, and no other', () => {
    setCountdown('pomodoro', { page: 'pomodoro', ends: [{ at: 1, path: '' }] });
    clearCountdown('drive');
    expect(countdown()).not.toBeNull();
    setCountdown('pomodoro', { page: 'pomodoro', ends: [] });
    expect(countdown()).toBeNull();
    setCountdown('pomodoro', { page: 'pomodoro', ends: [{ at: 1 }] });
    setCountdown('pomodoro', null);
    expect(countdown()).toBeNull();
  });
  it('refuses what is not a time', () => {
    expect(() => setCountdown('x', { page: 'x', ends: [{ at: 'soon', path: '' }] })).toThrow(/setCountdown/);
    expect(() => setCountdown('x', 'soon')).toThrow(/setCountdown/);
  });
  it('writes the time', () => {
    expect([clockText(222), clockText(3900), clockText(-5)]).toEqual(['03:42', '1:05:00', '00:00']);
  });
  it('counts up from a stopwatch once no end is left', () => {
    setCountdown('pomodoro', { page: 'pomodoro', ends: [{ at: 5000, path: 'focus' }], since: [{ from: -60_000, path: '' }] });
    expect(shownAt(countdown(), 1000)).toEqual({ text: '00:04', path: 'focus' });
    expect(shownAt(countdown(), 6000)).toEqual({ text: '01:06', path: '' });
    setCountdown('pomodoro', { page: 'pomodoro', ends: [], since: [{ from: 0, path: '' }] });
    expect(shownAt(countdown(), 2500)).toEqual({ text: '00:02', path: '' });
    expect(() => setCountdown('x', { page: 'x', ends: [], since: [{ from: 'then' }] })).toThrow(/setCountdown/);
  });
});
