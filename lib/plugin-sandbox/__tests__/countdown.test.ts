import { afterEach, describe, expect, it } from 'vitest';
import { clearCountdown, countdown, nextEnd, setCountdown, timeLeft } from '../countdown';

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
  it('writes the time left', () => {
    expect([timeLeft(222_000), timeLeft(3_900_000), timeLeft(-5)]).toEqual(['03:42', '1:05:00', '00:00']);
  });
});
