// @vitest-environment jsdom
import { createElement as h } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetReach, PROBE_EVERY, useUnreachable } from '../src/lib/reach.js';

const View = ({ client }) => h('p', { 'data-testid': 'down' }, [...useUnreachable(client, ['/nas', '/zion'])].join(','));
const tick = (ms = 1) => act(() => vi.advanceTimersByTimeAsync(ms));
const down = () => screen.getByTestId('down').textContent;

describe('network folders that do not answer', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { cleanup(); forgetReach(); vi.useRealTimers(); });

  it('are marked, and cleared when they answer again', async () => {
    let code = 'no_answer';
    const client = { list: vi.fn(async (path) => { if (path === '/zion' && code) throw Object.assign(new Error(code), { code }); return []; }) };
    render(h(View, { client }));
    await tick(); await tick();
    expect(down()).toBe('/zion');
    code = 'rate_limited';                                 // says nothing about the folder
    await tick(PROBE_EVERY); await tick();
    expect(down()).toBe('/zion');
    code = null;
    await tick(PROBE_EVERY); await tick();
    expect(down()).toBe('');
  });

  it('asks one at a time, and stops with the view', async () => {
    const client = { list: vi.fn(() => new Promise(() => {})) };
    const view = render(h(View, { client }));
    await tick(PROBE_EVERY * 3);
    expect(client.list).toHaveBeenCalledTimes(1);
    view.unmount();
  });
});
