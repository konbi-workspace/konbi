import { createElement as h } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { COUNT, line, puzzle, SIZE, wordAt } from '../src/lib/game.js';
import { THEMES } from '../src/lib/words.js';
import { setApi } from '../src/lib/host.js';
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
