// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { solutions, sudoku } from '../src/lib/sudoku.js';

const days = Array.from({ length: 120 }, (_, i) => new Date(Date.UTC(2026, 11, 14 + i)).toISOString().slice(0, 10));

describe('the day’s sudoku', () => {
  it('has exactly one solution, the one it gives, every day for four months', () => {
    for (const day of days) {
      const { given, solution } = sudoku(day);
      expect(solutions(solution), day).toBe(1);
      expect(solutions(given), day).toBe(1);
      expect(given.every((v, i) => v === 0 || v === solution[i]), day).toBe(true);
    }
  }, 60000);
  it('is the same for everyone that day, another the next', () => {
    expect(sudoku('2026-12-17')).toEqual(sudoku('2026-12-17'));
    expect(sudoku('2026-12-18').given).not.toEqual(sudoku('2026-12-17').given);
  });
  it('gets harder through the week', () => {
    expect(sudoku('2026-12-14').level).toBe('easy');
    expect(sudoku('2026-12-17').level).toBe('medium');
    expect(sudoku('2026-12-20').level).toBe('expert');
    const clues = (day) => sudoku(day).given.filter(Boolean).length;
    expect(clues('2026-12-14')).toBeGreaterThan(clues('2026-12-20'));
  });
});
