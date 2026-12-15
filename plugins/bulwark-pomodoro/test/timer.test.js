import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { setApi } from '../src/lib/host.js';
import { asEvent, clock, initial, KEY, pause, read, remaining, skip, start, tick } from '../src/lib/timer.js';
import { watch } from '../src/index.js';
import { PomodoroPanel } from '../src/ui/timer.js';

const MIN = 60_000;
const t0 = Date.parse('2026-12-13T09:00:00Z');

function host(kept) {
  const store = { [KEY]: kept };
  const api = { store, i18n: { t: (k) => k }, toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() },
    storage: { get: async (k) => store[k] ?? null, set: async (k, v) => { store[k] = v; } },
    notifications: { show: vi.fn(async () => 'toast') }, calendar: { createEvent: vi.fn(async () => ({})) } };
  setApi(api);
  return api;
}
afterEach(cleanup);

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
});

describe('the plugin', () => {
  it('ends a phase in the background and says so, once', async () => {
    const api = host(start(initial(Date.now()), Date.now() - 26 * MIN));
    await watch(api);
    await watch(api);
    expect(api.notifications.show).toHaveBeenCalledTimes(1);
    expect(api.store[KEY].phase).toBe('short');
  });
  it('starts from the panel, takes the selected event as subject, and notes the focus done', async () => {
    const api = host({ ...initial(Date.now()), last: { label: 'Devis', start: t0, end: t0 + 25 * MIN } });
    render(h(PomodoroPanel, { context: { event: { title: 'Réunion' } } }));
    fireEvent.click(await screen.findByRole('button', { name: 'button.start' }));
    await screen.findByRole('button', { name: 'button.pause' });
    fireEvent.click(screen.getByRole('button', { name: 'label.fromEvent' }));
    await vi.waitFor(() => expect(api.store[KEY].label).toBe('Réunion'));
    fireEvent.click(screen.getByRole('button', { name: 'calendar.add' }));
    await vi.waitFor(() => expect(api.calendar.createEvent).toHaveBeenCalledWith({ title: 'Devis', start: '2026-12-13T09:00:00Z', end: '2026-12-13T09:25:00Z' }));
  });
  it('has every word in every language', () => {
    const { locales } = JSON.parse(readFileSync('manifest.json', 'utf8'));
    for (const l of Object.values(locales)) expect(Object.keys(l)).toEqual(Object.keys(locales.en));
  });
});
