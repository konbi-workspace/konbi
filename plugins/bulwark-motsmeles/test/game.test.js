import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { COUNT, dayKey, line, puzzle, SIZE, wordAt } from '../src/lib/game.js';
import { THEMES } from '../src/lib/words.js';
import { setApi } from '../src/lib/host.js';
import { record, summary } from '../src/lib/times.js';
import { GamePage } from '../src/ui/game-page.js';

/** Where a word stands in the grid, by looking everywhere. */
function find(rows, word) {
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const cells = line([x, y], [i, j]);
    if (cells?.length === word.length && cells.map(([a, b]) => rows[b][a]).join('') === word) return [[x, y], [i, j]];
  }
  return null;
}

afterEach(cleanup);

describe('the day’s grid', () => {
  it('holds every word it lists, every day, in each language', () => {
    for (const language of Object.keys(THEMES)) {
      for (let d = 1; d <= 28; d++) {
        const day = `2027-02-${String(d).padStart(2, '0')}`;
        const { rows, words } = puzzle(day, language);
        expect(words.length, `${day} ${language}`).toBeGreaterThanOrEqual(COUNT - 2);
        for (const w of words) expect(find(rows, w), `${day} ${language} ${w}`).not.toBeNull();
      }
    }
  });
  it('is the same for everyone that day, another the next', () => {
    expect(puzzle('2026-12-14', 'fr')).toEqual(puzzle('2026-12-14', 'fr'));
    expect(puzzle('2026-12-15', 'fr').rows).not.toEqual(puzzle('2026-12-14', 'fr').rows);
  });
  it('lists only words of capitals, short enough', () => {
    for (const themes of Object.values(THEMES)) for (const { words } of themes) for (const w of words) expect(w).toMatch(/^[A-Z]{3,12}$/);
  });
  it('reads a word both ways, on lines and diagonals only', () => {
    expect(wordAt(['CAT', 'xxx', 'xxx'], line([2, 0], [0, 0]), ['CAT'])).toBe('CAT');
    expect(line([0, 0], [2, 1])).toBeNull();
  });
});

describe('the page', () => {
  it('strikes a word off when its two ends are chosen, and keeps it for the day', async () => {
    const kept = {};
    setApi({ i18n: { locale: 'fr', t: (k) => k }, storage: { get: async (k) => kept[k], set: async (k, v) => { kept[k] = v; } } });
    render(h(GamePage));
    const grid = await screen.findByTestId('grid');
    const letters = [...grid.querySelectorAll('[data-cell]')].map((c) => c.textContent);
    const rows = Array.from({ length: SIZE }, (_, y) => letters.slice(y * SIZE, (y + 1) * SIZE).join(''));
    const word = screen.getByTestId('words').querySelector('li').textContent;
    for (const [x, y] of find(rows, word)) await act(async () => { fireEvent.keyDown(grid.querySelector(`[data-cell="${x},${y}"]`), { key: 'Enter' }); });
    expect(screen.getByTestId('words').querySelector('li').getAttribute('data-found')).toBe('true');
    expect(kept.today.found[0][0]).toBe(word);
  });
});

describe('each day’s time', () => {
  it('keeps the best of a day, and a year at most', () => {
    expect(record({}, '2026-12-14', 300)).toEqual({ '2026-12-14': 300 });
    const kept = { '2026-12-14': 300 };
    expect(record(kept, '2026-12-14', 320)).toBe(kept);
    expect(record(kept, '2026-12-14', 250)).toEqual({ '2026-12-14': 250 });
    expect(record(kept, '2026-12-14', 0)).toBe(kept);
    const year = {};
    for (let i = 0; i < 366; i++) year[`2025-${String(i).padStart(4, '0')}`] = 100;
    const next = record(year, '2026-12-14', 90);
    expect(Object.keys(next)).toHaveLength(366);
    expect(next['2025-0000']).toBeUndefined();
    expect(next['2026-12-14']).toBe(90);
  });

  it('shows the last seven days and the best', () => {
    const { week, best } = summary({ '2026-12-14': 312, '2026-12-01': 200, '2026-12-10': 400 }, '2026-12-14');
    expect(week.map(([d]) => d)).toEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
    expect(week[2][1]).toBe(400);
    expect(week[3][1]).toBeNull();
    expect(best).toBe(200);
  });

  it('records the time with the account when the grid is finished, and reads it again when it arrives', async () => {
    const kept = { today: { day: dayKey(new Date()), language: 'fr', found: [], seconds: 42 } }, synced = [];
    let changed;
    setApi({ i18n: { locale: 'fr', t: (k) => k }, storage: {
      get: async (k) => kept[k], set: async (k, v, o) => { kept[k] = v; if (o?.sync) synced.push(k); },
      onChange: (fn) => { changed = fn; return () => {}; } } });
    render(h(GamePage));
    const grid = await screen.findByTestId('grid');
    const letters = [...grid.querySelectorAll('[data-cell]')].map((c) => c.textContent);
    const rows = Array.from({ length: SIZE }, (_, y) => letters.slice(y * SIZE, (y + 1) * SIZE).join(''));
    const words = [...screen.getByTestId('words').querySelectorAll('li')].map((li) => li.textContent);
    for (const word of words) {
      for (const [x, y] of find(rows, word)) await act(async () => { fireEvent.keyDown(grid.querySelector(`[data-cell="${x},${y}"]`), { key: 'Enter' }); });
    }
    await act(async () => {});
    expect(synced).toContain('times');
    expect(kept.times[dayKey(new Date())]).toBeGreaterThanOrEqual(42);
    kept.times = { ...kept.times, '2000-01-01': 5 };
    await act(async () => { changed(['times']); });
    expect(screen.getByTestId('best').textContent).toBe('times.best');
  });
});
