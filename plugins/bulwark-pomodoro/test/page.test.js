import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { setApi } from '../src/lib/host.js';
import { initial, KEY, start } from '../src/lib/timer.js';
import * as timers from '../src/lib/timers.js';
import * as stopwatch from '../src/lib/stopwatch.js';
import { activate, forget, watch } from '../src/index.js';
import { TimePage } from '../src/ui/page.js';

const MIN = 60_000;

function host(store = {}) {
  const api = { store, i18n: { t: (k) => k, locale: 'fr' }, toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() },
    storage: { get: async (k) => store[k] ?? null, set: async (k, v) => { store[k] = v; } },
    ui: { setPages: vi.fn(async () => {}), setCountdown: vi.fn(async () => {}), openPage: vi.fn() },
    tasks: { list: vi.fn(async () => [{ id: 't1', title: 'Devis Martin', dueDate: '2026-12-18' }]) },
    notifications: { show: vi.fn(async () => 'toast') }, calendar: { createEvent: vi.fn(async () => ({})) } };
  setApi(api);
  forget();
  return api;
}
const press = async (name) => fireEvent.click(await screen.findByRole('button', { name }));
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('the plugin', () => {
  it('is an app on Home only, never in a bar', async () => {
    vi.useFakeTimers();
    const api = host();
    await activate(api);
    expect(api.ui.setPages).toHaveBeenCalledWith([expect.objectContaining({ id: 'pomodoro', homeOnly: true, keepAlive: true })]);
  });
  it('ends timers and focus in the background, says so once, and tells the bar what is next', async () => {
    const now = Date.now();
    const list = timers.add(timers.add([], 'Long', 30, now), 'Thé', 5, now - 6 * MIN);
    const api = host({ [timers.KEY]: list, [KEY]: start(initial(now), now - 26 * MIN) });
    await watch(api, now);
    await watch(api, now);
    expect(api.notifications.show).toHaveBeenCalledTimes(2);
    expect(api.store[KEY].phase).toBe('short');
    expect(api.ui.setCountdown).toHaveBeenCalledTimes(1);
    expect(api.ui.setCountdown).toHaveBeenCalledWith({ page: 'pomodoro', ends: [{ at: now + 30 * MIN, path: '' }] });
    await watch(api, now + 31 * MIN);
    expect(api.ui.setCountdown).toHaveBeenLastCalledWith(null);
  });
  it('starts a named timer and a free one', async () => {
    const api = host();
    render(h(TimePage));
    fireEvent.change(await screen.findByLabelText('timer.name'), { target: { value: 'Thé' } });
    fireEvent.click((await screen.findAllByRole('button', { name: 'timer.minutes' }))[0]);
    await vi.waitFor(() => expect(api.store[timers.KEY]?.length).toBeGreaterThan(0));
    await press('timer.free');
    fireEvent.change(screen.getByLabelText('timer.freeLabel'), { target: { value: '42' } });
    fireEvent.submit(screen.getByLabelText('timer.freeLabel').closest('form'));
    await vi.waitFor(() => expect(api.store[timers.KEY][0].minutes).toBe(42));
  });
  it('runs the stopwatch and puts it in the calendar once', async () => {
    const api = host();
    render(h(TimePage, { path: 'chrono' }));
    await press('button.start');
    await press('button.lap');
    await press('button.stop');
    await press('calendar.add');
    await vi.waitFor(() => expect(api.store[stopwatch.KEY].added).toBe(true));
    expect(api.calendar.createEvent).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'calendar.add' })).toBeNull());
  });
  it('ties the focus to a task, and keeps the tab in the address', async () => {
    const api = host();
    render(h(TimePage));
    fireEvent.click(screen.getByRole('tab', { name: 'tab.focus' }));
    expect(api.ui.openPage).toHaveBeenCalledWith('pomodoro', 'focus', { replace: true });
    await press('task.choose');
    await press('Devis Martin');
    await vi.waitFor(() => expect(api.store[KEY]).toMatchObject({ label: 'Devis Martin', task: { id: 't1' } }));
  });
  it('has every word in every language', () => {
    const { locales } = JSON.parse(readFileSync('manifest.json', 'utf8'));
    for (const l of Object.values(locales)) expect(Object.keys(l).sort()).toEqual(Object.keys(locales.en).sort());
  });
});
