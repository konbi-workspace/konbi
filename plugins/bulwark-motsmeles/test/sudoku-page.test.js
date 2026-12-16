import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { dayKey } from '../src/lib/game.js';
import { setApi } from '../src/lib/host.js';
import { sudoku } from '../src/lib/sudoku.js';
import { SudokuPage } from '../src/ui/sudoku-page.js';

afterEach(cleanup);

const open = async (kept = {}, sent = []) => {
  const board = { ranking: [{ name: 'Ada L.', seconds: 321, you: true }], overall: [{ name: 'Ada L.', wins: 3, podiums: 4, played: 5, best: 280, you: true }] };
  setApi({
    i18n: { locale: 'fr', t: (k) => k },
    storage: { get: async (k) => kept[k], set: async (k, v) => { kept[k] = v; } },
    proxy: {
      accounts: async () => [{ credentialId: 'service', connected: true, origin: 'http://games' }],
      fetch: async (_c, url, init) => { sent.push({ url, ...init }); return { status: 200, body: JSON.stringify(board) }; },
    },
  });
  render(h(SudokuPage));
  await screen.findByTestId('sudoku-grid');
  return kept;
};
const press = async (selector) => act(async () => { fireEvent.click(document.querySelector(selector)); });

describe('the sudoku page', () => {
  const day = dayKey(new Date());
  const { given, solution } = sudoku(day);
  const empty = given.indexOf(0);
  const base = { day, values: [...given], notes: Array(81).fill(0), seconds: 100, errors: 0, started: true };

  it('takes no digit before Start', async () => {
    const kept = await open();
    await press(`[data-cell="${empty}"]`);
    await act(async () => { fireEvent.keyDown(window, { key: String(solution[empty]) }); });
    expect(kept['sudoku-today']).toBeUndefined();
    await act(async () => { fireEvent.click(screen.getByText('sudoku.start')); });
    expect(kept['sudoku-today'].started).toBe(true);
  });

  it('places a right digit and counts a wrong one', async () => {
    const kept = await open({ 'sudoku-today': { ...base } });
    await press(`[data-cell="${empty}"]`);
    await press(`[data-digit="${(solution[empty] % 9) + 1}"]`);
    expect(kept['sudoku-today'].errors).toBe(1);
    expect(kept['sudoku-today'].values[empty]).toBe(0);
    await press(`[data-digit="${solution[empty]}"]`);
    expect(kept['sudoku-today'].values[empty]).toBe(solution[empty]);
  });

  it('sends the time with its penalties once the grid is full', async () => {
    const values = [...solution]; values[empty] = 0;
    const sent = [];
    await open({ 'sudoku-today': { ...base, values, errors: 2 } }, sent);
    expect(sent.some((r) => r.method === 'POST')).toBe(false);
    await press(`[data-cell="${empty}"]`);
    await act(async () => { fireEvent.keyDown(window, { key: String(solution[empty]) }); });
    await act(async () => {});
    const post = sent.find((r) => r.method === 'POST');
    expect(post.url).toBe('http://games/account/games/sudoku');
    expect(JSON.parse(post.body)).toEqual({ day, seconds: 160 });
  });

  it('shows the day and the all-time ranking', async () => {
    await open();
    await act(async () => {});
    expect((await screen.findByTestId('sudoku-ranking')).textContent).toContain('Ada L.');
    await press('[data-tab="overall"]');
    expect(screen.getByTestId('sudoku-ranking').textContent).toContain('sudoku.overall.row');
  });
});
